const test = require('node:test');
const assert = require('node:assert/strict');
const { FINDINGS_REGISTER } = require('../sheetConfig');
const {
    ID_URL_MISSING,
    ALREADY_FILLED,
    findPatternDuplicates,
    headerMismatches,
    headerRefusal,
    matchFindingById,
    matchFindingRows,
    matchStatusCode,
    openFindingRows
} = require('../findingMatch');
const { findingUpdateData } = require('../googleSheets');
const { SEVERITY, severityError } = require('../../shared/severity');

function emptyRow(id, url) {
    const row = new Array(13).fill('');
    row[0] = id;
    row[1] = url;
    return row;
}

test('matches one canonical URL and refuses a missing, duplicate, or filled row', () => {
    const rows = [
        emptyRow('1', 'https://www.gaadibazaar.in/'),
        emptyRow('2', 'https://Example.com/page/?utm_source=ad'),
        emptyRow('15', 'https://www.gaadibazaar.in/chola-vehicles/'),
        emptyRow('31', 'https://www.gaadibazaar.in/chola-vehicles')
    ];
    rows[1][4] = 'Nagging';

    assert.equal(matchFindingRows(rows, 'https://www.gaadibazaar.in').match.rowNumber, 5);
    assert.equal(matchFindingRows(rows, 'https://example.com/page').error, ALREADY_FILLED);
    assert.match(matchFindingRows(rows, 'https://www.gaadibazaar.in/chola-vehicles/').error, /7, 8/);
    assert.equal(matchFindingRows(rows, 'https://missing.example/').error, 'URL not found in column B.');
});

test('a non-gaadibazaar URL present in column B is saved', () => {
    const rows = [emptyRow('8', 'https://shop.example/item')];
    const resolved = matchFindingRows(rows, 'https://shop.example/item?utm_source=ad');
    assert.equal(resolved.match.rowNumber, 5);
    assert.equal(resolved.match.findingId, '8');
    const updates = findingUpdateData(resolved.match.rowNumber, {
        pageStep: 2,
        patternCategory: 'False Urgency',
        severity: 'LOW',
        screenshotFilename: '008_20261210-150000.png',
        screenshotTime: '3.00 pm - 10/12/2026',
        rawObservation: 'A banner was visible.'
    });
    assert.deepEqual(updates.map((item) => item.range.match(/!([A-Z]+)/)[1]), ['C', 'E', 'H', 'I', 'J', 'K', 'L']);
    assert.equal(updates.find((item) => item.range.endsWith('E5')).values[0][0], 'False Urgency');
});

test('a URL missing from column B returns 404', () => {
    const resolved = matchFindingRows([emptyRow('1', 'https://www.gaadibazaar.in/cars')], 'https://other.example/missing');
    assert.equal(resolved.error, 'URL not found in column B.');
    assert.equal(matchStatusCode(resolved.error), 404);
});

test('returns the single open Finding ID for a URL', () => {
    const rows = [
        emptyRow('33', 'https://www.gaadibazaar.in/cars'),
        emptyRow('34', 'https://www.gaadibazaar.in/bikes')
    ];
    const open = openFindingRows(rows, 'https://www.gaadibazaar.in/cars/');
    assert.deepEqual(open.rows, [{ findingId: '33', rowNumber: 5 }]);
    assert.equal(matchFindingById(rows, 'https://www.gaadibazaar.in/cars', '33').match.findingId, '33');
});

test('selects one open Finding ID and leaves the other duplicate row untouched', () => {
    const rows = [
        emptyRow('15', 'https://www.gaadibazaar.in/chola-vehicles/'),
        emptyRow('31', 'https://www.gaadibazaar.in/chola-vehicles')
    ];
    const open = openFindingRows(rows, 'https://www.gaadibazaar.in/chola-vehicles');
    assert.deepEqual(open.rows, [
        { findingId: '15', rowNumber: 5 },
        { findingId: '31', rowNumber: 6 }
    ]);
    const selected = matchFindingById(rows, 'https://www.gaadibazaar.in/chola-vehicles/', '31');
    assert.equal(selected.match.rowNumber, 6);
    const updates = findingUpdateData(selected.match.rowNumber, {
        pageStep: 1,
        patternCategory: 'Nagging',
        screenshotFilename: '31_20261210-160000.png',
        screenshotTime: '4.00 pm - 10/12/2026',
        rawObservation: 'A prompt was visible.'
    });
    assert.ok(updates.every((item) => item.range.includes('6')));
    assert.equal(updates.some((item) => item.range.includes('5')), false);
});

test('refuses a Finding ID that does not match the URL and an already filled row', () => {
    const rows = [
        emptyRow('4', 'https://www.gaadibazaar.in/cars'),
        emptyRow('9', 'https://shop.example/other')
    ];
    rows[1][2] = '3';
    const wrongUrl = matchFindingById(rows, 'https://www.gaadibazaar.in/cars', '9');
    assert.equal(wrongUrl.error, ID_URL_MISSING);
    assert.equal(matchStatusCode(wrongUrl.error), 404);
    assert.equal(wrongUrl.match, undefined);
    const filled = matchFindingById(rows, 'https://shop.example/other', '9');
    assert.equal(filled.error, ALREADY_FILLED);
    assert.equal(matchStatusCode(filled.error), 409);
});

test('detects a URL and pattern only on rows that already have data', () => {
    const rows = [
        emptyRow('1', 'https://example.com/page'),
        emptyRow('2', 'https://example.com/page?b=1')
    ];
    rows[0][4] = 'Potential Nagging';
    rows[0][11] = 'The popup returned.';
    assert.deepEqual(
        findPatternDuplicates(rows, 'https://example.com/page/?utm_source=x', 'Potential Nagging'),
        [5]
    );
    assert.deepEqual(findPatternDuplicates(rows, 'https://example.com/page', 'Forced Action'), []);
});

test('refuses to write when a header differs', () => {
    const actual = FINDINGS_REGISTER.expectedHeaders.slice();
    actual[11] = 'Observation';
    const mismatches = headerMismatches(actual, FINDINGS_REGISTER.expectedHeaders);
    assert.equal(mismatches[0].column, 'L');
    assert.match(headerRefusal(FINDINGS_REGISTER.name, mismatches), /Refusing to write/);
    assert.equal(headerRefusal(FINDINGS_REGISTER.name, []), null);
});

test('builds one RAW cell per owned column and does not touch locked columns', () => {
    const updates = findingUpdateData(12, {
        pageStep: 3,
        patternCategory: 'Potential Nagging',
        severity: 'MEDIUM',
        screenshotFilename: '012_20261202-113400.png',
        screenshotTime: '11.34 am - 2/12/2026',
        rawObservation: 'The popup returned after refresh.'
    });
    const letters = updates.map((item) => item.range.match(/!([A-Z]+)/)[1]);
    assert.deepEqual(letters, ['C', 'E', 'H', 'I', 'J', 'K', 'L']);
    assert.equal(updates.find((item) => item.range.endsWith('H12')).values[0][0], 'MEDIUM');
    assert.equal(updates.find((item) => item.range.endsWith('J12')).values[0][0], '012_20261202-113400.png');
    assert.equal(updates.find((item) => item.range.endsWith('L12')).values[0][0], 'The popup returned after refresh.');
    assert.equal(updates.find((item) => item.range.endsWith('I12')).values[0][0], 'Yes');
    for (const forbidden of ['A', 'B', 'D', 'F', 'G', 'M', 'N', 'O', 'P', 'Q', 'R']) {
        assert.equal(letters.includes(forbidden), false);
    }
});

test('accepts only the live Severity list and the save route returns 400 otherwise', () => {
    SEVERITY.forEach((value) => assert.equal(severityError(value), null));
    assert.match(severityError('LOW '), /Severity must be one of/);
    assert.match(severityError('High'), /Severity must be one of/);
});

test('refuses a row whose Severity cell is already populated', () => {
    const rows = [emptyRow('33', 'https://www.gaadibazaar.in/cars')];
    rows[0][7] = 'LOW';
    const filled = matchFindingById(rows, 'https://www.gaadibazaar.in/cars', '33');
    assert.equal(filled.error, ALREADY_FILLED);
    assert.equal(matchStatusCode(filled.error), 409);
    assert.equal(openFindingRows(rows, 'https://www.gaadibazaar.in/cars').rows.length, 0);
});
