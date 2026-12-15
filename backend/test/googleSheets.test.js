const test = require('node:test');
const assert = require('node:assert/strict');
const {
    findNextAvailableRow,
    getSpreadsheetConfig,
    verifyFindingRow
} = require('../googleSheets');

const finding = {
    pageStep: 2,
    patternCategory: 'Potential False Urgency',
    severity: 'HIGH/CRITICAL',
    screenshotFilename: '004_20261202-113400.png',
    screenshotTime: '11.34 am - 2/12/2026',
    rawObservation: 'A timer is displayed beside the purchase button.'
};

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

test('verifies owned cells read back from the matched row', () => {
    const row = new Array(12).fill('');
    row[2] = '2';
    row[4] = finding.patternCategory;
    row[7] = finding.severity;
    row[8] = 'Yes';
    row[9] = finding.screenshotFilename;
    row[10] = finding.screenshotTime;
    row[11] = finding.rawObservation;

    assert.doesNotThrow(() => verifyFindingRow(row, finding, 8));
    assert.throws(() => verifyFindingRow(row, { ...finding, rawObservation: 'different' }, 8), /L8/);
});
