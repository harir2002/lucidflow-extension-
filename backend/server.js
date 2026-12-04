require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const {
    findNextAvailableRow,
    getNextFindingId,
    getSpreadsheetConfig,
    readFindingRow,
    readFindingRows,
    verifyFindingRow,
    writeFinding
} = require('./googleSheets');

const app = express();
app.use(cors());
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

app.get('/next-finding-id', async (req, res) => {
    let stage = 'resolving Google spreadsheet';
    try {
        res.set('Cache-Control', 'no-store');
        const { spreadsheetId, sheetName } = getSpreadsheetConfig();
        stage = 'reading Google spreadsheet';
        const rows = await readFindingRows(spreadsheetId, sheetName);
        const findingId = getNextFindingId(rows);
        res.json({ findingId });
    } catch (error) {
        console.error(`❌ Error while ${stage}:`, error.message);
        if (error.odooDebug) console.error('Odoo traceback:\n', error.odooDebug);
        res.status(500).json({ error: `Failed while ${stage}: ${error.message}` });
    }
});

app.post('/save-finding', async (req, res) => {
    let stage = 'validating finding';
    try {
        const { journeyId, scope, patternCategory, pageStep, rawObservation, imageBase64, url } = req.body || {};
        const cleanJourneyId = typeof journeyId === 'string' ? journeyId.trim() : '';
        const cleanPatternCategory = typeof patternCategory === 'string' ? patternCategory.trim() : '';
        const cleanRawObservation = typeof rawObservation === 'string' ? rawObservation.trim() : '';
        const cleanUrl = typeof url === 'string' ? url.trim() : '';
        const parsedPageStep = pageStep === undefined || pageStep === '' ? NaN : Number(pageStep);
        const missingFields = [];

        if (!cleanJourneyId) missingFields.push('Journey ID');
        if (!Number.isInteger(parsedPageStep) || parsedPageStep < 1) missingFields.push('valid Page / Step');
        if (typeof scope !== 'string' || !scope.trim()) missingFields.push('Scope');
        if (!cleanPatternCategory) missingFields.push('Pattern Category');
        if (!cleanRawObservation) missingFields.push('Raw Factual Observation');
        if (!cleanUrl) missingFields.push('Page URL');
        if (!imageBase64) missingFields.push('Screenshot');
        if (missingFields.length) {
            return res.status(400).json({ error: `Complete all required fields: ${missingFields.join(', ')}.` });
        }

        if (!['Single Page / Flow', 'Site-Wide / Template'].includes(scope.trim())) {
            return res.status(400).json({ error: 'Scope must be Single Page / Flow or Site-Wide / Template.' });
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

        console.log(`Saving finding for journey ${cleanJourneyId}...`);

        // --- 1. VALIDATE IMAGE & READ GOOGLE SHEET ---
        const image = parseImageData(imageBase64);
        stage = 'resolving Google spreadsheet';
        const { spreadsheetId, sheetName } = getSpreadsheetConfig();
        stage = 'reading Google spreadsheet';
        const existingRows = await readFindingRows(spreadsheetId, sheetName);
        const findingId = getNextFindingId(existingRows);
        const screenshotFilename = `${findingId}.${image.extension}`;
        const spreadsheetFinding = {
            findingId,
            journeyId: cleanJourneyId,
            url: cleanUrl,
            pageStep: parsedPageStep,
            scope: scope.trim(),
            patternCategory: cleanPatternCategory,
            screenshotFilename,
            rawObservation: cleanRawObservation
        };
        const nextRowIndex = findNextAvailableRow(existingRows);
        console.log(`Writing ${findingId} to Google spreadsheet ${spreadsheetId}, worksheet ${sheetName}, row ${nextRowIndex}.`);

        stage = 'reading Knowledge article';
        const knowledgeArticleId = resolveKnowledgeArticleId();
        const article = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
        if (!Array.isArray(article) || !article[0]) {
            throw new Error("Could not find the configured Knowledge article.");
        }

        // --- 2. CREATE IMAGE & ADD FINDING TO KNOWLEDGE ---
        stage = 'creating image attachment';
        const attachmentId = await executeOdoo('ir.attachment', 'create', [{
            name: screenshotFilename,
            raw: image.base64,
            mimetype: image.mimetype,
            res_model: 'knowledge.article',
            res_id: knowledgeArticleId
        }]);
        
        console.log(`✅ Image saved to Knowledge. Attachment ID: ${attachmentId}`);

        stage = 'embedding finding in Knowledge article';
        const attachmentTokens = await executeOdoo('ir.attachment', 'generate_access_token', [[attachmentId]]);
        if (!Array.isArray(attachmentTokens) || !attachmentTokens[0]) {
            throw new Error("Could not generate an access token for the screenshot.");
        }
        const imageUrl = `/web/image/${attachmentId}?access_token=${encodeURIComponent(attachmentTokens[0])}`;
        const category = cleanPatternCategory;
        const knowledgeEntry = `<h3>${escapeHtml(findingId)}</h3><p>Category: ${escapeHtml(category)}</p><p><img src="${imageUrl}" alt="Screenshot for ${escapeHtml(findingId)}" class="img img-fluid"/></p>`;
        await executeOdoo('knowledge.article', 'write', [[knowledgeArticleId], {
            body: `${article[0].body || ''}${knowledgeEntry}`
        }]);

        stage = 'verifying Knowledge article update';
        const savedArticle = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
        const savedArticleBody = Array.isArray(savedArticle) && savedArticle[0] ? savedArticle[0].body : null;
        if (typeof savedArticleBody !== 'string' || !savedArticleBody.includes(findingId) || !savedArticleBody.includes(imageUrl)) {
            throw new Error("Odoo did not return the finding content saved to the Knowledge article.");
        }

        stage = 'writing Google spreadsheet';
        await writeFinding(spreadsheetId, sheetName, nextRowIndex, spreadsheetFinding);

        stage = 'verifying Google spreadsheet write';
        const savedRow = await readFindingRow(spreadsheetId, sheetName, nextRowIndex);
        verifyFindingRow(savedRow, spreadsheetFinding);

        console.log(`✅ Verified Google spreadsheet ${spreadsheetId}, worksheet ${sheetName}, row ${nextRowIndex} (Finding ID: ${findingId}).`);
        
        res.json({
            success: true,
            attachmentId,
            findingId,
            screenshotFilename,
            spreadsheetId,
            worksheet: sheetName,
            row: nextRowIndex
        });

    } catch (error) {
        console.error(`❌ Error while ${stage}:`, error.message);
        if (error.odooDebug) console.error("Odoo traceback:\n", error.odooDebug);
        res.status(500).json({ error: `Failed while ${stage}: ${error.message}` });
    }
});

authenticateOdoo().then(() => {
    app.listen(5000, () => console.log('🚀 LucidFlow Backend running on http://localhost:5000'));
});