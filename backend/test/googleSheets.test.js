const test = require('node:test');
const assert = require('node:assert/strict');
const {
    findNextAvailableRow,
    findingUpdateData,
    getNextFindingId,
    getSpreadsheetConfig,
    verifyFindingRow
} = require('../googleSheets');

const finding = {
    findingId: 'F-104',
    journeyId: 'J-42',
    url: 'https://example.com/page',
    pageStep: 2,
    scope: 'Single Page / Flow',
    patternCategory: 'False Urgency',
    screenshotFilename: 'F-104.jpg',
    rawObservation: 'A timer is displayed beside the purchase button.'
};

test('chooses the next ID after the highest existing Finding ID', () => {
    assert.equal(getNextFindingId([['F-101'], ['F-103'], ['Other ID']]), 'F-104');
});

test('starts Finding IDs at F-101 when no IDs exist', () => {
    assert.equal(getNextFindingId([]), 'F-101');
});

test('reads spreadsheet ID and tab name from environment configuration', () => {
    const originalSheetId = process.env.GOOGLE_SHEET_ID;
    const originalSpreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
    const originalSheetUrl = process.env.GOOGLE_SPREADSHEET_URL;
    const originalSheetName = process.env.GOOGLE_SHEET_NAME;
    try {
        delete process.env.GOOGLE_SPREADSHEET_URL;
        delete process.env.GOOGLE_SPREADSHEET_ID;
        process.env.GOOGLE_SHEET_ID = 'https://docs.google.com/spreadsheets/d/sheet_123/edit?gid=0';
        process.env.GOOGLE_SHEET_NAME = 'Findings';

        assert.deepEqual(getSpreadsheetConfig(), {
            spreadsheetId: 'sheet_123',
            sheetName: 'Findings'
        });
    } finally {
        if (originalSheetId === undefined) delete process.env.GOOGLE_SHEET_ID;
        else process.env.GOOGLE_SHEET_ID = originalSheetId;
        if (originalSpreadsheetId === undefined) delete process.env.GOOGLE_SPREADSHEET_ID;
        else process.env.GOOGLE_SPREADSHEET_ID = originalSpreadsheetId;
        if (originalSheetUrl === undefined) delete process.env.GOOGLE_SPREADSHEET_URL;
        else process.env.GOOGLE_SPREADSHEET_URL = originalSheetUrl;
        if (originalSheetName === undefined) delete process.env.GOOGLE_SHEET_NAME;
        else process.env.GOOGLE_SHEET_NAME = originalSheetName;
    }
});

test('uses the first empty row starting at row 5', () => {
    assert.equal(findNextAvailableRow([['F-101'], [], ['F-103']]), 6);
    assert.equal(findNextAvailableRow([['F-101'], ['F-102']]), 7);
});

test('maps finding details to columns A-F and M-N without overwriting G-L', () => {
    assert.deepEqual(findingUpdateData("Findings' Register", 5, finding), [
        {
            range: "'Findings'' Register'!A5:F5",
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
            range: "'Findings'' Register'!M5:N5",
            values: [[finding.screenshotFilename, finding.rawObservation]]
        }
    ]);
});

test('verifies values read back from Google Sheets', () => {
    const row = new Array(14).fill('');
    row.splice(0, 6, 'F-104', 'J-42', 'https://example.com/page', '2', 'Single Page / Flow', 'False Urgency');
    row[12] = 'F-104.jpg';
    row[13] = finding.rawObservation;

    assert.doesNotThrow(() => verifyFindingRow(row, finding));
    assert.throws(() => verifyFindingRow([], finding), /column A/);
});
