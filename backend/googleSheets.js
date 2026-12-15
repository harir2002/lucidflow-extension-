const axios = require('axios');
const crypto = require('crypto');
const { CORE_JOURNEYS, FINDINGS_REGISTER, PAGE_WISE_AUDIT } = require('./sheetConfig');
const { headerMismatches, headerRefusal } = require('./findingMatch');

const DATA_START_ROW = 5;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const HEADER_CACHE_MS = 5 * 60 * 1000;
const SHEETS_BUSY_MESSAGE = 'Google Sheets is busy, try again in a minute';
const LOOKUP_COLUMNS = [
    { letter: 'A', index: 0 },
    { letter: 'B', index: 1 },
    { letter: 'C', index: 2 },
    { letter: 'E', index: 4 },
    { letter: 'H', index: 7 },
    { letter: 'I', index: 8 },
    { letter: 'J', index: 9 },
    { letter: 'K', index: 10 },
    { letter: 'L', index: 11 }
];
let cachedAccessToken = null;
let tokenExpiresAt = 0;
let headerCache = null;
let sheetsReadCount = 0;
let nowFn = () => Date.now();
let sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let httpRequest = (config) => axios(config);
let testAccessToken = null;

function base64Url(value) {
    return Buffer.from(value)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function getServiceAccountCredentials() {
    const rawCredentials = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    let credentials = {};
    if (rawCredentials) {
        try {
            credentials = JSON.parse(rawCredentials);
        } catch {
            throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON must contain valid JSON credentials.');
        }
    }

    const clientEmail = credentials.client_email || process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const privateKey = credentials.private_key || process.env.GOOGLE_PRIVATE_KEY;
    if (!clientEmail || !privateKey) {
        throw new Error('Set GOOGLE_SERVICE_ACCOUNT_JSON or both GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY.');
    }

    return {
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n')
    };
}

function getSpreadsheetConfig() {
    const configuredValue = (
        process.env.GOOGLE_SPREADSHEET_URL ||
        process.env.GOOGLE_SPREADSHEET_ID ||
        process.env.GOOGLE_SHEET_ID ||
        ''
    ).trim();
    let spreadsheetId = configuredValue;

    if (/^https?:\/\//i.test(configuredValue)) {
        let spreadsheetUrl;
        try {
            spreadsheetUrl = new URL(configuredValue);
        } catch {
            throw new Error('GOOGLE_SPREADSHEET_URL must be a valid Google Sheets URL.');
        }
        const match = spreadsheetUrl.pathname.match(/^\/spreadsheets\/d\/([^/]+)/);
        if (spreadsheetUrl.hostname !== 'docs.google.com' || !match) {
            throw new Error('GOOGLE_SPREADSHEET_URL must use the Google Sheets /spreadsheets/d/<id> URL.');
        }
        spreadsheetId = match[1];
    }

    if (!spreadsheetId || !/^[A-Za-z0-9_-]+$/.test(spreadsheetId)) {
        throw new Error('Set GOOGLE_SPREADSHEET_ID to the spreadsheet ID, or GOOGLE_SPREADSHEET_URL to its Google Sheets URL.');
    }

    const sheetName = (process.env.GOOGLE_SHEET_NAME || '').trim();
    if (!sheetName) {
        throw new Error('Set GOOGLE_SHEET_NAME to the exact worksheet tab name.');
    }

    return { spreadsheetId, sheetName };
}

function findNextAvailableRow(rows) {
    const existingRows = rows || [];
    const emptyRowIndex = existingRows.findIndex(row => (
        !row || row.every(value => value === '' || value === null || value === undefined)
    ));
    return DATA_START_ROW + (emptyRowIndex === -1 ? existingRows.length : emptyRowIndex);
}

function quoteSheetName(sheetName) {
    return `'${sheetName.replace(/'/g, "''")}'`;
}

function findingUpdateData(rowNumber, finding) {
    const quotedSheet = quoteSheetName(FINDINGS_REGISTER.name);
    const owned = FINDINGS_REGISTER.ownedColumns;
    const cells = [
        [owned.pageStep, finding.pageStep],
        [owned.patternCategory, finding.patternCategory],
        [owned.severity, finding.severity],
        [owned.clientReviewRequired, 'Yes'],
        [owned.screenshotFilename, finding.screenshotFilename],
        [owned.screenshotTime, finding.screenshotTime],
        [owned.rawObservation, finding.rawObservation]
    ];
    return cells.map(([letter, value]) => ({
        range: `${quotedSheet}!${letter}${rowNumber}`,
        values: [[value == null ? '' : String(value)]]
    }));
}

function verifyFindingRow(row, finding, rowNumber) {
    const owned = FINDINGS_REGISTER.ownedColumns;
    const expected = {
        [owned.pageStep]: String(finding.pageStep),
        [owned.patternCategory]: finding.patternCategory,
        [owned.severity]: finding.severity,
        [owned.clientReviewRequired]: 'Yes',
        [owned.screenshotFilename]: finding.screenshotFilename,
        [owned.screenshotTime]: finding.screenshotTime,
        [owned.rawObservation]: finding.rawObservation
    };
    for (const [letter, value] of Object.entries(expected)) {
        const index = letter.charCodeAt(0) - 65;
        if (String((row || [])[index] || '') !== value) {
            throw new Error(`Spreadsheet value verification failed at ${letter}${rowNumber}.`);
        }
    }
}

async function getAccessToken() {
    if (testAccessToken) return testAccessToken;
    if (cachedAccessToken && Date.now() < tokenExpiresAt - 60000) {
        return cachedAccessToken;
    }

    const { clientEmail, privateKey } = getServiceAccountCredentials();
    const issuedAt = Math.floor(Date.now() / 1000);
    const unsignedToken = [
        base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })),
        base64Url(JSON.stringify({
            iss: clientEmail,
            scope: 'https://www.googleapis.com/auth/spreadsheets',
            aud: TOKEN_URL,
            iat: issuedAt,
            exp: issuedAt + 3600
        }))
    ].join('.');
    const signature = crypto.createSign('RSA-SHA256')
        .update(unsignedToken)
        .sign(privateKey);
    const assertion = `${unsignedToken}.${base64Url(signature)}`;

    let response;
    try {
        response = await axios.post(TOKEN_URL, new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion
        }).toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
    } catch (error) {
        const message = error.response && error.response.data && error.response.data.error_description;
        throw new Error(`Google authentication failed${message ? `: ${message}` : '.'}`);
    }

    if (!response.data || !response.data.access_token) {
        throw new Error('Google authentication response did not include an access token.');
    }
    cachedAccessToken = response.data.access_token;
    tokenExpiresAt = Date.now() + Number(response.data.expires_in || 3600) * 1000;
    return cachedAccessToken;
}

function serializeParams(params) {
    const parts = [];
    for (const [key, value] of Object.entries(params || {})) {
        const values = Array.isArray(value) ? value : [value];
        for (const item of values) {
            if (item == null) continue;
            parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(item))}`);
        }
    }
    return parts.join('&');
}

function backoffMs(failedAttempt) {
    const base = Math.min(32000, 1000 * (2 ** (failedAttempt - 1)));
    return Math.min(32000, Math.floor(base * (0.5 + Math.random() * 0.5)));
}

function sheetsErrorMessage(error) {
    return error.response && error.response.data &&
        error.response.data.error && error.response.data.error.message;
}

function isRetryableStatus(error) {
    const status = error && error.response && error.response.status;
    return status === 429 || (status >= 500 && status <= 599);
}

async function sheetsRequest(method, url, data, params) {
    let lastError = null;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
            const accessToken = await getAccessToken();
            if (String(method).toLowerCase() === 'get') sheetsReadCount += 1;
            return await httpRequest({
                method,
                url,
                data,
                params,
                paramsSerializer: serializeParams,
                headers: { Authorization: `Bearer ${accessToken}` }
            });
        } catch (error) {
            lastError = error;
            if (!isRetryableStatus(error) || attempt === 4) break;
            await sleepFn(backoffMs(attempt));
        }
    }
    if (isRetryableStatus(lastError)) {
        const busy = new Error(SHEETS_BUSY_MESSAGE);
        busy.statusCode = 503;
        throw busy;
    }
    const message = sheetsErrorMessage(lastError);
    const wrapped = new Error(`Google Sheets request failed${message ? `: ${message}` : '.'}`);
    if (lastError && lastError.response && lastError.response.status) {
        wrapped.statusCode = lastError.response.status;
    }
    throw wrapped;
}

function headerRange(tab) {
    const lastColumn = String.fromCharCode(64 + tab.expectedHeaders.length);
    return `${quoteSheetName(tab.name)}!A${tab.headerRow}:${lastColumn}${tab.headerRow}`;
}

async function batchGetValues(spreadsheetId, ranges) {
    const response = await sheetsRequest(
        'get',
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchGet`,
        undefined,
        { ranges, majorDimension: 'ROWS' }
    );
    return response.data.valueRanges || [];
}

async function assertWritableHeaders(spreadsheetId) {
    const now = nowFn();
    if (headerCache && headerCache.spreadsheetId === spreadsheetId && now < headerCache.expiresAt) {
        return;
    }
    const tabs = [FINDINGS_REGISTER, CORE_JOURNEYS, PAGE_WISE_AUDIT];
    const valueRanges = await batchGetValues(spreadsheetId, tabs.map(headerRange));
    const problems = [];
    const warnings = [];
    tabs.forEach((tab, index) => {
        const values = valueRanges[index] && valueRanges[index].values;
        const actual = values && values[0] || [];
        const mismatches = headerMismatches(actual, tab.expectedHeaders);
        const refusal = headerRefusal(tab.name, mismatches);
        if (!refusal) return;
        if (tab.name === FINDINGS_REGISTER.name) problems.push(refusal);
        else warnings.push(refusal);
    });
    if (warnings.length) {
        console.warn(`Sheet header warning. Save is allowed because only Findings Register blocks a write. ${warnings.join(' | ')}`);
    }
    if (problems.length) {
        const error = new Error(problems.join(' | '));
        error.statusCode = 409;
        throw error;
    }
    headerCache = { spreadsheetId, expiresAt: now + HEADER_CACHE_MS };
}

function columnCells(valueRange) {
    const values = valueRange && valueRange.values || [];
    return values.map((row) => (row && row[0] != null ? String(row[0]) : ''));
}

function zipLookupColumns(valueRanges) {
    const lists = LOOKUP_COLUMNS.map((column, position) => ({
        index: column.index,
        cells: columnCells(valueRanges[position])
    }));
    const height = lists.reduce((max, list) => Math.max(max, list.cells.length), 0);
    const rows = [];
    for (let rowIndex = 0; rowIndex < height; rowIndex += 1) {
        const row = new Array(12).fill('');
        for (const list of lists) row[list.index] = list.cells[rowIndex] || '';
        rows.push(row);
    }
    return rows;
}

function lookupRanges() {
    const sheet = quoteSheetName(FINDINGS_REGISTER.name);
    const start = FINDINGS_REGISTER.firstDataRow;
    return LOOKUP_COLUMNS.map((column) => `${sheet}!${column.letter}${start}:${column.letter}`);
}

async function readFindingRows(spreadsheetId) {
    const valueRanges = await batchGetValues(spreadsheetId, lookupRanges());
    return zipLookupColumns(valueRanges);
}

async function writeFinding(spreadsheetId, rowNumber, finding) {
    return sheetsRequest(
        'post',
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        {
            valueInputOption: 'RAW',
            data: findingUpdateData(rowNumber, finding)
        },
        undefined
    );
}

async function readFindingRow(spreadsheetId, rowNumber) {
    const range = `${quoteSheetName(FINDINGS_REGISTER.name)}!A${rowNumber}:L${rowNumber}`;
    const valueRanges = await batchGetValues(spreadsheetId, [range]);
    const values = valueRanges[0] && valueRanges[0].values;
    return values && values[0] || [];
}

function clearHeaderCache() {
    headerCache = null;
}

function resetSheetsReadCount() {
    sheetsReadCount = 0;
}

function getSheetsReadCount() {
    return sheetsReadCount;
}

function setSheetsNowForTests(fn) {
    nowFn = fn || (() => Date.now());
}

function setSheetsSleepForTests(fn) {
    sleepFn = fn || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
}

function setSheetsHttpForTests(fn) {
    httpRequest = fn || ((config) => axios(config));
    testAccessToken = fn ? 'test-token' : null;
}

module.exports = {
    SHEETS_BUSY_MESSAGE,
    assertWritableHeaders,
    clearHeaderCache,
    findNextAvailableRow,
    findingUpdateData,
    getAccessToken,
    getSheetsReadCount,
    getSpreadsheetConfig,
    readFindingRow,
    readFindingRows,
    resetSheetsReadCount,
    setSheetsHttpForTests,
    setSheetsNowForTests,
    setSheetsSleepForTests,
    verifyFindingRow,
    writeFinding
};
