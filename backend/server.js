require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const {
    assertWritableHeaders,
    getSheetsReadCount,
    getSpreadsheetConfig,
    readFindingRow,
    readFindingRows,
    resetSheetsReadCount,
    SHEETS_BUSY_MESSAGE,
    verifyFindingRow,
    writeFinding
} = require('./googleSheets');
const {
    formatScreenshotFilename,
    formatScreenshotTime,
    canonicaliseUrl,
    writtenPattern
} = require('../shared/canonicalUrl');
const { findPatternDuplicates, matchFindingById, matchStatusCode, openFindingRows } = require('./findingMatch');
const { severityError } = require('../shared/severity');
const { allowedOrigins, originAllowed, requireApiKey } = require('./access');

const app = express();
const extensionOrigins = process.env.EXTENSION_ORIGIN || '';
const odooDisabled = process.env.ODOO_DISABLED === '1';
app.use(cors({
    origin(origin, callback) {
        callback(null, originAllowed(origin, extensionOrigins));
    }
}));
app.use(express.json({ limit: '50mb' }));

function requiredEnv(name) {
    const value = process.env[name];
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Missing required environment variable ${name}. Set it in backend/.env.`);
    }
    return value.trim();
}

const ODOO_URL = requiredEnv('ODOO_URL');
const db = requiredEnv('ODOO_DB');
const username = requiredEnv('ODOO_USERNAME');
const password = requiredEnv('ODOO_API_KEY');
let uid = null;

async function odooRequest(service, method, args) {
    const payload = { jsonrpc: "2.0", method: "call", params: { service, method, args } };
    try {
        const response = await axios.post(`${ODOO_URL}/jsonrpc`, payload, {
            headers: { 'Content-Type': 'application/json' },
            maxBodyLength: Infinity,
            maxContentLength: Infinity
        });
        if (response.data.error) {
            const rpcError = response.data.error;
            const rpcData = rpcError.data || {};
            const error = new Error(rpcData.message || rpcError.message || "Odoo API Error");
            error.odooDebug = rpcData.debug;
            throw error;
        }
        return response.data.result;
    } catch (err) {
        if (err.response) throw new Error(`Odoo HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`);
        throw err;
    }
}

async function authenticateOdoo() {
    try {
        const result = await odooRequest("common", "authenticate", [db, username, password, {}]);
        if (!result) throw new Error("Invalid credentials");
        uid = result;
        console.log(`✅ Authenticated with Odoo. UID: ${uid}`);
    } catch (error) {
        console.error("❌ Authentication failed:", error.message);
        process.exit(1);
    }
}

async function executeOdoo(model, method, args, kwargs = {}) {
    if (!uid) throw new Error("Not authenticated yet.");
    return await odooRequest("object", "execute_kw", [db, uid, password, model, method, args, kwargs]);
}

function resolveKnowledgeArticleId() {
    const configuredValue = (process.env.KNOWLEDGE_ARTICLE_URL || process.env.KNOWLEDGE_ARTICLE_ID || '').trim();
    if (/^\d+$/.test(configuredValue)) {
        const id = Number(configuredValue);
        if (Number.isSafeInteger(id) && id > 0) return id;
        throw new Error("KNOWLEDGE_ARTICLE_ID must be a positive numeric record ID.");
    }

    let knowledgeUrl;
    try {
        knowledgeUrl = new URL(configuredValue);
    } catch {
        throw new Error("Set KNOWLEDGE_ARTICLE_URL to the Odoo Knowledge article link, or KNOWLEDGE_ARTICLE_ID to its numeric record ID.");
    }

    if (knowledgeUrl.origin !== new URL(ODOO_URL).origin) {
        throw new Error("KNOWLEDGE_ARTICLE_URL must use the configured ODOO_URL host.");
    }

    const match = knowledgeUrl.pathname.match(/\/odoo\/knowledge\/(\d+)\/?$/);
    if (!match) {
        throw new Error("KNOWLEDGE_ARTICLE_URL must use the /odoo/knowledge/<id> route.");
    }

    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("KNOWLEDGE_ARTICLE_URL does not contain a valid Knowledge article record ID.");
    }
    return id;
}

function parseImageData(imageData) {
    if (typeof imageData !== 'string') {
        throw new Error("Image data must be a base64 string.");
    }

    const dataUrlMatch = imageData.match(/^data:(image\/(?:jpeg|png|webp));base64,(.*)$/is);
    const mimetype = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : 'image/jpeg';
    const rawBase64 = dataUrlMatch ? dataUrlMatch[2] : imageData;

    if (!rawBase64 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(rawBase64)) {
        throw new Error("Image data is empty or is not valid base64.");
    }

    const imageBuffer = Buffer.from(rawBase64, 'base64');
    if (!imageBuffer.length || imageBuffer.toString('base64') !== rawBase64) {
        throw new Error("Image data is empty or is not valid base64.");
    }

    return {
        base64: imageBuffer.toString('base64'),
        mimetype,
        extension: mimetype === 'image/jpeg' ? 'jpg' : mimetype.slice('image/'.length)
    };
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sendMatchError(res, error) {
    return res.status(matchStatusCode(error)).json({ error });
}

const openRowsCache = new Map();
const OPEN_ROWS_CACHE_MS = 10000;

function openRowsCacheKey(spreadsheetId, pageUrl) {
    const canonical = canonicaliseUrl(pageUrl);
    if (!canonical) return '';
    return spreadsheetId + '\n' + canonical;
}

function cachedOpenRows(key) {
    const hit = openRowsCache.get(key);
    if (!hit) return null;
    if (Date.now() >= hit.expiresAt) {
        openRowsCache.delete(key);
        return null;
    }
    return hit.rows;
}

app.get('/health', (req, res) => {
    res.status(200).json({ ok: true });
});

app.get('/open-rows', requireApiKey, async (req, res) => {
    watchSheetReads(res);
    let stage = 'checking sheet headers';
    try {
        res.set('Cache-Control', 'no-store');
        const pageUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
        if (!pageUrl) return res.status(400).json({ error: 'Page URL is required.' });
        const { spreadsheetId } = getSpreadsheetConfig();
        const cacheKey = openRowsCacheKey(spreadsheetId, pageUrl);
        if (!cacheKey) return res.status(400).json({ error: 'Page URL must be a valid HTTP or HTTPS URL.' });
        const cached = cachedOpenRows(cacheKey);
        if (cached) return res.json({ rows: cached });
        await assertWritableHeaders(spreadsheetId);
        stage = 'reading Google spreadsheet';
        const rows = await readFindingRows(spreadsheetId);
        const opened = openFindingRows(rows, pageUrl);
        if (opened.error) return res.status(400).json({ error: opened.error });
        openRowsCache.set(cacheKey, { expiresAt: Date.now() + OPEN_ROWS_CACHE_MS, rows: opened.rows });
        res.json({ rows: opened.rows });
    } catch (error) {
        sendRouteError(res, stage, error);
    }
});

function watchSheetReads(res) {
    resetSheetsReadCount();
    res.on('finish', () => {
        console.log(`Sheets read requests: ${getSheetsReadCount()}`);
    });
}

function sendRouteError(res, stage, error) {
    console.error(`❌ Error while ${stage}:`, error.message);
    if (error.odooDebug) console.error('Odoo traceback:\n', error.odooDebug);
    if (error.message === SHEETS_BUSY_MESSAGE) {
        return res.status(error.statusCode || 503).json({ error: error.message });
    }
    return res.status(error.statusCode || 500).json({ error: `Failed while ${stage}: ${error.message}` });
}

app.get('/next-finding-id', async (req, res) => {
    watchSheetReads(res);
    let stage = 'checking sheet headers';
    try {
        res.set('Cache-Control', 'no-store');
        const pageUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
        if (!pageUrl) return res.status(400).json({ error: 'Page URL is required.' });
        const { spreadsheetId } = getSpreadsheetConfig();
        await assertWritableHeaders(spreadsheetId);
        stage = 'reading Google spreadsheet';
        const rows = await readFindingRows(spreadsheetId);
        const resolved = matchFindingRows(rows, pageUrl);
        if (resolved.error) return sendMatchError(res, resolved.error);
        res.json({ findingId: resolved.match.findingId, row: resolved.match.rowNumber });
    } catch (error) {
        sendRouteError(res, stage, error);
    }
});

app.post('/save-finding', requireApiKey, async (req, res) => {
    watchSheetReads(res);
    let stage = 'validating finding';
    try {
        const { patternCategory, pageStep, rawObservation, imageBase64, url, findingId, severity } = req.body || {};
        const cleanPattern = typeof patternCategory === 'string' ? patternCategory.trim() : '';
        const cleanRawObservation = typeof rawObservation === 'string' ? rawObservation.trim() : '';
        const cleanUrl = typeof url === 'string' ? url.trim() : '';
        const cleanFindingId = findingId == null ? '' : String(findingId).trim();
        const cleanSeverity = typeof severity === 'string' ? severity : '';
        const parsedPageStep = pageStep === undefined || pageStep === '' ? NaN : Number(pageStep);
        const missingFields = [];

        if (!cleanFindingId) missingFields.push('Finding ID');
        if (!Number.isInteger(parsedPageStep) || parsedPageStep < 1) missingFields.push('valid Page / Step');
        if (!cleanPattern) missingFields.push('Pattern Category');
        if (!cleanSeverity) missingFields.push('Severity');
        if (!cleanRawObservation) missingFields.push('Raw Factual Observation');
        if (!cleanUrl) missingFields.push('Page URL');
        if (!imageBase64) missingFields.push('Screenshot');
        if (missingFields.length) {
            return res.status(400).json({ error: `Complete all required fields: ${missingFields.join(', ')}.` });
        }

        const invalidSeverity = severityError(cleanSeverity);
        if (invalidSeverity) return res.status(400).json({ error: invalidSeverity });

        let writtenCategory;
        try {
            writtenCategory = writtenPattern(cleanPattern, 'High');
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
        let parsedUrl;
        try {
            parsedUrl = new URL(cleanUrl);
        } catch {
            return res.status(400).json({ error: 'Page URL must be a valid HTTP or HTTPS URL.' });
        }
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            return res.status(400).json({ error: 'Page URL must be a valid HTTP or HTTPS URL.' });
        }
        const image = parseImageData(imageBase64);
        stage = 'checking sheet headers';
        const { spreadsheetId } = getSpreadsheetConfig();
        await assertWritableHeaders(spreadsheetId);
        stage = 'reading Google spreadsheet';
        const existingRows = await readFindingRows(spreadsheetId);
        const resolved = matchFindingById(existingRows, cleanUrl, cleanFindingId);
        if (resolved.error) return sendMatchError(res, resolved.error);
        const duplicates = findPatternDuplicates(existingRows, cleanUrl, writtenCategory);
        if (duplicates.length) {
            return res.status(409).json({
                error: `This URL and pattern are already logged on row ${duplicates.join(', ')}.`
            });
        }

        stage = 'confirming the matched row is still empty';
        const freshRow = await readFindingRow(spreadsheetId, resolved.match.rowNumber);
        const confirmed = matchFindingById([freshRow], cleanUrl, cleanFindingId, resolved.match.rowNumber);
        if (confirmed.error) return sendMatchError(res, confirmed.error);

        const capturedAt = new Date();
        const matchedFindingId = confirmed.match.findingId;
        const screenshotFilename = formatScreenshotFilename(matchedFindingId, capturedAt);
        const screenshotTime = formatScreenshotTime(capturedAt);
        const spreadsheetFinding = {
            pageStep: parsedPageStep,
            patternCategory: writtenCategory,
            severity: cleanSeverity,
            screenshotFilename,
            screenshotTime,
            rawObservation: cleanRawObservation
        };
        console.log(`Writing finding ${matchedFindingId} on row ${confirmed.match.rowNumber}.`);

        stage = 'writing Google spreadsheet';
        await writeFinding(spreadsheetId, confirmed.match.rowNumber, spreadsheetFinding);
        stage = 'verifying Google spreadsheet write';
        const savedRow = await readFindingRow(spreadsheetId, confirmed.match.rowNumber);
        verifyFindingRow(savedRow, spreadsheetFinding, confirmed.match.rowNumber);
        const cacheKey = openRowsCacheKey(spreadsheetId, cleanUrl);
        if (cacheKey) openRowsCache.delete(cacheKey);

        const sheetResult = {
            success: true,
            findingId: matchedFindingId,
            screenshotFilename,
            screenshotTime,
            spreadsheetId,
            worksheet: 'Findings Register',
            row: confirmed.match.rowNumber
        };

        if (odooDisabled) {
            console.log(`Verified Findings Register row ${confirmed.match.rowNumber} (Finding ID: ${matchedFindingId}). Odoo skipped.`);
            return res.json({ ...sheetResult, partial: false, odooDisabled: true });
        }

        try {
            stage = 'reading Knowledge article';
            const knowledgeArticleId = resolveKnowledgeArticleId();
            const article = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
            if (!Array.isArray(article) || !article[0]) {
                throw new Error('Could not find the configured Knowledge article.');
            }
            stage = 'creating image attachment';
            const attachmentId = await executeOdoo('ir.attachment', 'create', [{
                name: screenshotFilename,
                raw: image.base64,
                mimetype: image.mimetype,
                res_model: 'knowledge.article',
                res_id: knowledgeArticleId
            }]);
            stage = 'embedding finding in Knowledge article';
            const attachmentTokens = await executeOdoo('ir.attachment', 'generate_access_token', [[attachmentId]]);
            if (!Array.isArray(attachmentTokens) || !attachmentTokens[0]) {
                throw new Error('Could not generate an access token for the screenshot.');
            }
            const imageUrl = `/web/image/${attachmentId}?access_token=${encodeURIComponent(attachmentTokens[0])}`;
            const knowledgeEntry = `<h3>${escapeHtml(matchedFindingId)}</h3><p>Category: ${escapeHtml(writtenCategory)}</p><p><img src="${imageUrl}" alt="Screenshot for ${escapeHtml(matchedFindingId)}" class="img img-fluid"/></p>`;
            await executeOdoo('knowledge.article', 'write', [[knowledgeArticleId], {
                body: `${article[0].body || ''}${knowledgeEntry}`
            }]);
            stage = 'verifying Knowledge article update';
            const savedArticle = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
            const savedArticleBody = Array.isArray(savedArticle) && savedArticle[0] ? savedArticle[0].body : null;
            if (typeof savedArticleBody !== 'string' || !savedArticleBody.includes(matchedFindingId) || !savedArticleBody.includes(imageUrl)) {
                throw new Error('Odoo did not return the finding content saved to the Knowledge article.');
            }
            console.log(`Verified Findings Register row ${confirmed.match.rowNumber} (Finding ID: ${matchedFindingId}).`);
            res.json({ ...sheetResult, attachmentId, partial: false });
        } catch (error) {
            console.error(`❌ Sheet row ${confirmed.match.rowNumber} was saved, then Odoo failed while ${stage}:`, error.message);
            if (error.odooDebug) console.error('Odoo traceback:\n', error.odooDebug);
            return res.json({
                ...sheetResult,
                partial: true,
                warning: `Saved to Google Sheets row ${confirmed.match.rowNumber}, but Odoo Knowledge was not updated: ${error.message}`
            });
        }
        return;

    } catch (error) {
        sendRouteError(res, stage, error);
    }
});

async function boot() {
    if (!allowedOrigins(extensionOrigins).length) {
        console.error('EXTENSION_ORIGIN is not set. Browser saves are rejected until it lists chrome-extension://<extension-id>.');
    }
    if (!process.env.LUCIDFLOW_API_KEY) {
        console.error('LUCIDFLOW_API_KEY is not set. /open-rows and /save-finding will refuse every request.');
    }
    try {
        const { spreadsheetId } = getSpreadsheetConfig();
        await assertWritableHeaders(spreadsheetId);
        console.log('Sheet headers match the expected layout.');
    } catch (error) {
        console.error(error.message);
    }
    const port = Number(process.env.PORT) || 5000;
    app.listen(port, () => console.log('LucidFlow Backend running on port ' + port));
}

if (odooDisabled) {
    console.log('ODOO_DISABLED=1: Odoo calls are skipped.');
    boot();
} else {
    authenticateOdoo().then(boot);
}