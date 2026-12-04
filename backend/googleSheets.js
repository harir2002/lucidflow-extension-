const axios = require('axios');
const crypto = require('crypto');

const DATA_START_ROW = 5;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
let cachedAccessToken = null;
let tokenExpiresAt = 0;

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

function getNextFindingId(rows) {
    let highestId = 100;
    for (const row of rows || []) {
        const match = row && typeof row[0] === 'string'
            ? row[0].trim().match(/^F-(\d+)$/i)
            : null;
        if (!match) continue;

        const numericId = Number(match[1]);
        if (Number.isSafeInteger(numericId) && numericId > highestId) {
            highestId = numericId;
        }
    }
    return `F-${highestId + 1}`;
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

function findingUpdateData(sheetName, rowNumber, finding) {
    const quotedSheet = quoteSheetName(sheetName);
    return [
        {
            range: `${quotedSheet}!A${rowNumber}:F${rowNumber}`,
            values: [[
                finding.findingId,
                finding.journeyId,
                finding.url,
                finding.pageStep,
                finding.scope,
                finding.patternCategory
            ]]
        },
        {
            range: `${quotedSheet}!M${rowNumber}:N${rowNumber}`,
            values: [[finding.screenshotFilename, finding.rawObservation]]
        }
    ];
}

function verifyFindingRow(row, finding) {
    const expected = [
        finding.findingId,
        finding.journeyId,
        finding.url,
        String(finding.pageStep),
        finding.scope,
        finding.patternCategory
    ];
    for (let index = 0; index < expected.length; index += 1) {
        if (String((row || [])[index] || '') !== expected[index]) {
            throw new Error(`Google Sheets value verification failed in column ${String.fromCharCode(65 + index)}.`);
        }
    }
    if (String((row || [])[12] || '') !== finding.screenshotFilename) {
        throw new Error('Google Sheets value verification failed in column M.');
    }
    if (String((row || [])[13] || '') !== finding.rawObservation) {
        throw new Error('Google Sheets value verification failed in column N.');
    }
}

async function getAccessToken() {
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

async function sheetsRequest(method, url, data, params) {
    const accessToken = await getAccessToken();
    try {
        return await axios({
            method,
            url,
            data,
            params,
            headers: { Authorization: `Bearer ${accessToken}` }
        });
    } catch (error) {
        const message = error.response && error.response.data &&
            error.response.data.error && error.response.data.error.message;
        throw new Error(`Google Sheets request failed${message ? `: ${message}` : '.'}`);
    }
}

async function readFindingRows(spreadsheetId, sheetName) {
    const range = `${quoteSheetName(sheetName)}!A${DATA_START_ROW}:N`;
    const response = await sheetsRequest(
        'get',
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        undefined,
        { majorDimension: 'ROWS' }
    );
    return response.data.values || [];
}

async function writeFinding(spreadsheetId, sheetName, rowNumber, finding) {
    return sheetsRequest(
        'post',
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        {
            valueInputOption: 'RAW',
            data: findingUpdateData(sheetName, rowNumber, finding)
        },
        undefined
    );
}

async function readFindingRow(spreadsheetId, sheetName, rowNumber) {
    const range = `${quoteSheetName(sheetName)}!A${rowNumber}:N${rowNumber}`;
    const response = await sheetsRequest(
        'get',
        `${SHEETS_API_URL}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        undefined,
        { majorDimension: 'ROWS' }
    );
    return response.data.values && response.data.values[0] || [];
}

module.exports = {
    findNextAvailableRow,
    findingUpdateData,
    getNextFindingId,
    getSpreadsheetConfig,
    readFindingRow,
    readFindingRows,
    verifyFindingRow,
    writeFinding
};
