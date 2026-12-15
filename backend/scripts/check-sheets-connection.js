const path = require('path');
const axios = require('axios');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

let tokenHttpError = null;
const originalPost = axios.post.bind(axios);
axios.post = async (url, ...args) => {
    try {
        return await originalPost(url, ...args);
    } catch (error) {
        if (String(url).includes('oauth2.googleapis.com/token')) tokenHttpError = error;
        throw error;
    }
};

const { getAccessToken, getSpreadsheetConfig } = require('../googleSheets');
const { CORE_JOURNEYS, FINDINGS_REGISTER, PAGE_WISE_AUDIT, SCOPE_TAB } = require('../sheetConfig');
const { SEVERITY } = require('../../shared/severity');

const EXPECTED_TITLE = (process.env.EXPECTED_SHEET_TITLE || 'Gaadibazaar-LucidFlow-V1').trim();
const HEADER_TABS = [CORE_JOURNEYS, PAGE_WISE_AUDIT, FINDINGS_REGISTER];
const EXPECTED_TABS = [SCOPE_TAB.name, ...HEADER_TABS.map((tab) => tab.name)];

function mask(value) {
    const text = String(value || '');
    if (!text) return '(empty)';
    return text.slice(0, 6) + '*'.repeat(Math.max(0, text.length - 6));
}

function redact(value) {
    let text = typeof value === 'string' ? value : JSON.stringify(value);
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const sheetSetting = process.env.GOOGLE_SHEET_ID;
    if (email) text = text.split(email).join(mask(email));
    if (sheetSetting) text = text.split(sheetSetting).join(mask(sheetSetting));
    text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (found) => mask(found));
    text = text.replace(/\b\d{8,}\b/g, (found) => mask(found));
    text = text.replace(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g, '[REDACTED KEY]');
    return text;
}

function quoteSheetName(sheetName) {
    return `'${String(sheetName).replace(/'/g, "''")}'`;
}

function httpDetails(error) {
    const status = error && error.response ? error.response.status : 'none';
    const body = error && error.response ? error.response.data : (error && error.message);
    return `HTTP ${status} ${redact(body)}`;
}

function likelyCause(status, bodyText) {
    const text = String(bodyText || '');
    if (status === 400 && /invalid_grant|invalid jwt|Invalid JWT/i.test(text)) {
        return 'Likely cause: wrong email or private key formatting.';
    }
    if (status === 403) {
        return 'Likely cause: the sheet is not shared with the service account as Editor, or the Sheets API is not enabled in its Google Cloud project.';
    }
    if (status === 404) return 'Likely cause: wrong sheet ID.';
    if (status === 400 && /Unable to parse range/i.test(text)) return 'Likely cause: the tab name is wrong.';
    return '';
}

function fail(name, detail) {
    console.log(`FAIL ${name}: ${detail}`);
    process.exit(1);
}

function pass(name, detail) {
    console.log(`PASS ${name}: ${detail}`);
}

function checkEnv() {
    const missing = [
        'GOOGLE_SERVICE_ACCOUNT_EMAIL',
        'GOOGLE_PRIVATE_KEY',
        'GOOGLE_SHEET_ID',
        'GOOGLE_SHEET_NAME'
    ].filter((name) => !String(process.env[name] || '').trim());
    if (missing.length) fail('ENV', `missing ${missing.join(', ')}`);

    const privateKey = process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n');
    if (!privateKey.startsWith('-----BEGIN PRIVATE KEY-----')) {
        fail('ENV', 'private key does not start with "-----BEGIN PRIVATE KEY-----" after converting literal \\n to newlines. Likely cause: wrong email or private key formatting.');
    }

    let spreadsheetId;
    let sheetName;
    try {
        ({ spreadsheetId, sheetName } = getSpreadsheetConfig());
    } catch (error) {
        fail('ENV', redact(error.message));
    }

    pass('ENV', `email=${mask(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL)} sheetId=${mask(spreadsheetId)} tab=${sheetName}`);
    return { spreadsheetId, sheetName };
}

async function checkToken() {
    try {
        const token = await getAccessToken();
        if (typeof token !== 'string' || !token) fail('TOKEN', 'getAccessToken() did not return a token');
        pass('TOKEN', `length=${token.length}`);
        return token;
    } catch (error) {
        const status = tokenHttpError && tokenHttpError.response ? tokenHttpError.response.status : 'none';
        const body = tokenHttpError && tokenHttpError.response ? tokenHttpError.response.data : error.message;
        const cause = likelyCause(status, redact(body));
        fail('TOKEN', `${httpDetails(tokenHttpError || error)}${cause ? ` ${cause}` : ''}`);
    }
}

async function sheetsGet(token, url, params) {
    try {
        return await axios.get(url, {
            params,
            headers: { Authorization: `Bearer ${token}` }
        });
    } catch (error) {
        const status = error.response ? error.response.status : 'none';
        const body = error.response ? error.response.data : error.message;
        const cause = likelyCause(status, redact(body));
        const wrapped = new Error(`${httpDetails(error)}${cause ? ` ${cause}` : ''}`);
        wrapped.status = status;
        throw wrapped;
    }
}

async function checkMetadata(token, spreadsheetId) {
    const sheetName = FINDINGS_REGISTER.name;
    let response;
    try {
        response = await sheetsGet(
            token,
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`,
            { fields: 'properties.title,sheets.properties.title' }
        );
    } catch (error) {
        fail('METADATA', error.message);
    }

    const title = response.data && response.data.properties ? response.data.properties.title : '';
    const actualTabs = ((response.data && response.data.sheets) || [])
        .map((sheet) => sheet && sheet.properties && sheet.properties.title)
        .filter((name) => typeof name === 'string');
    const missing = EXPECTED_TABS.filter((name) => !actualTabs.includes(name));
    const extra = actualTabs.filter((name) => !EXPECTED_TABS.includes(name));
    const envTab = (process.env.GOOGLE_SHEET_NAME || '').trim();
    const lines = [
        `title=${JSON.stringify(title)}`,
        `expectedTitle=${JSON.stringify(EXPECTED_TITLE)}`,
        `tabs=${JSON.stringify(actualTabs)}`,
        `missing=${JSON.stringify(missing)}`,
        `extra=${JSON.stringify(extra)}`,
        `envTabMatchesFindingsRegister=${envTab === sheetName}`
    ];
    const titleOk = title === EXPECTED_TITLE;
    const tabsOk = missing.length === 0 && extra.length === 0;
    if (!titleOk || !tabsOk) {
        fail('METADATA', lines.join(' | '));
    }
    pass('METADATA', lines.join(' | '));
}

async function readRange(token, spreadsheetId, range) {
    return sheetsGet(
        token,
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        { majorDimension: 'ROWS' }
    );
}

async function checkHeaders(token, spreadsheetId) {
    pass('HEADER Scope, Summary & KPIs', 'no single header row; header check skipped');
    const mismatches = [];
    for (const tab of HEADER_TABS) {
        const lastColumn = columnLetter(tab.expectedHeaders.length - 1);
        const range = `${quoteSheetName(tab.name)}!A${tab.headerRow}:${lastColumn}${tab.headerRow}`;
        let response;
        try {
            response = await readRange(token, spreadsheetId, range);
        } catch (error) {
            fail('HEADER ' + tab.name, error.message);
        }
        const actual = (response.data.values && response.data.values[0]) || [];
        console.log(tab.name + ' row ' + tab.headerRow);
        tab.expectedHeaders.forEach((expected, index) => {
            const found = actual[index] == null ? '' : String(actual[index]);
            console.log(`  ${columnLetter(index)}: ${JSON.stringify(found)}`);
            if (found !== expected) {
                mismatches.push(`${tab.name} ${columnLetter(index)}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}`);
            }
        });
        if (actual.length > tab.expectedHeaders.length) {
            for (let index = tab.expectedHeaders.length; index < actual.length; index += 1) {
                const found = actual[index] == null ? '' : String(actual[index]).trim();
                if (found) mismatches.push(`${tab.name} ${columnLetter(index)}: UNEXPECTED / needs confirmation (${JSON.stringify(found)})`);
            }
        }
    }
    if (mismatches.length) fail('HEADER', mismatches.join(' | '));
    pass('HEADER', 'Core Journeys, Page-Wise Audit, and Findings Register row 4 match the config');
    await checkDropdowns(token, spreadsheetId);
}

async function dropdownAt(token, spreadsheetId, a1) {
    const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + spreadsheetId
        + '?includeGridData=true'
        + '&fields=' + encodeURIComponent('sheets.properties.title,sheets.data.rowData.values.dataValidation')
        + '&ranges=' + encodeURIComponent(a1);
    const response = await axios.get(url, { headers: { Authorization: 'Bearer ' + token } });
    const sheet = (response.data.sheets || []).find((item) => item.properties.title === FINDINGS_REGISTER.name);
    const cell = sheet && sheet.data && sheet.data[0] && sheet.data[0].rowData && sheet.data[0].rowData[0]
        && sheet.data[0].rowData[0].values && sheet.data[0].rowData[0].values[0];
    const rule = cell && cell.dataValidation && cell.dataValidation.condition;
    return (rule && rule.values || []).map((item) => item.userEnteredValue);
}

async function checkDropdowns(token, spreadsheetId) {
    let severity = [];
    let review = [];
    try {
        severity = await dropdownAt(token, spreadsheetId, "'Findings Register'!H5");
        review = await dropdownAt(token, spreadsheetId, "'Findings Register'!I5");
    } catch (error) {
        console.log('WARNING VALIDATION: ' + redact(error.message));
        return;
    }
    const same = severity.length === SEVERITY.length && severity.every((value, index) => value === SEVERITY[index]);
    if (!same) {
        console.log('WARNING VALIDATION H: live ' + JSON.stringify(severity) + ' shared ' + JSON.stringify(SEVERITY));
    } else {
        pass('VALIDATION H', JSON.stringify(severity));
    }
    if (!review.includes('Yes')) {
        console.log('WARNING VALIDATION I: live ' + JSON.stringify(review) + ' does not allow "Yes"');
    } else {
        pass('VALIDATION I', JSON.stringify(review));
    }
}

async function checkRegisterOccupancy(token, spreadsheetId) {
    const range = `${quoteSheetName(FINDINGS_REGISTER.name)}!A${FINDINGS_REGISTER.firstDataRow}:L`;
    let response;
    try {
        response = await readRange(token, spreadsheetId, range);
    } catch (error) {
        fail('REGISTER ROWS', error.message);
    }
    const rows = response.data.values || [];
    let preseeded = 0;
    let filled = 0;
    rows.forEach((row) => {
        const id = row && row[0] != null ? String(row[0]).trim() : '';
        const url = row && row[1] != null ? String(row[1]).trim() : '';
        if (id || url) preseeded += 1;
        if (rowHasOwnedData(row)) filled += 1;
    });
    pass('REGISTER ROWS', `preseeded=${preseeded} alreadyFilled=${filled}`);
}

async function main() {
    const { spreadsheetId } = checkEnv();
    const token = await checkToken();
    await checkMetadata(token, spreadsheetId);
    await checkHeaders(token, spreadsheetId);
    await checkRegisterOccupancy(token, spreadsheetId);
}

main().catch((error) => {
    console.log(`FAIL UNEXPECTED: ${redact(error.message || error)}`);
    process.exit(1);
});
