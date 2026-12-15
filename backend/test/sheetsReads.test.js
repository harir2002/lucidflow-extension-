const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { CORE_JOURNEYS, FINDINGS_REGISTER, PAGE_WISE_AUDIT } = require('../sheetConfig');
const {
    SHEETS_BUSY_MESSAGE,
    assertWritableHeaders,
    clearHeaderCache,
    getSheetsReadCount,
    readFindingRow,
    readFindingRows,
    resetSheetsReadCount,
    setSheetsHttpForTests,
    setSheetsNowForTests,
    setSheetsSleepForTests
} = require('../googleSheets');

const originalPost = axios.post;

function headerValues() {
    return [FINDINGS_REGISTER, CORE_JOURNEYS, PAGE_WISE_AUDIT].map((tab) => ({
        values: [tab.expectedHeaders.slice()]
    }));
}

function sheetsError(status) {
    const error = new Error(`HTTP ${status}`);
    error.response = { status, data: { error: { message: `status ${status}` } } };
    return error;
}

test.before(() => {
    axios.post = async () => ({ data: { access_token: 'tok', expires_in: 3600 } });
});

test.after(() => {
    axios.post = originalPost;
    setSheetsHttpForTests(null);
    setSheetsNowForTests(null);
    setSheetsSleepForTests(null);
    clearHeaderCache();
});

test('caches a verified header batch for five minutes', async () => {
    clearHeaderCache();
    resetSheetsReadCount();
    let now = 1_000_000;
    const calls = [];
    setSheetsNowForTests(() => now);
    setSheetsHttpForTests(async (config) => {
        calls.push(config);
        return { data: { valueRanges: headerValues() } };
    });

    await assertWritableHeaders('sheet-1');
    await assertWritableHeaders('sheet-1');
    assert.equal(calls.length, 1);
    assert.equal(getSheetsReadCount(), 1);
    assert.match(calls[0].url, /values:batchGet$/);
    assert.equal(calls[0].params.ranges.length, 3);

    now += (5 * 60 * 1000) + 1;
    await assertWritableHeaders('sheet-1');
    assert.equal(calls.length, 2);
    assert.equal(getSheetsReadCount(), 2);
});

test('refuses a one-column shift on Findings Register', async () => {
    clearHeaderCache();
    resetSheetsReadCount();
    setSheetsHttpForTests(async () => {
        const ranges = headerValues();
        ranges[0].values[0] = FINDINGS_REGISTER.expectedHeaders.filter((name) => name !== 'Severity');
        return { data: { valueRanges: ranges } };
    });

    await assert.rejects(
        () => assertWritableHeaders('sheet-1'),
        /Refusing to write[\s\S]*Findings Register: H: expected "Severity", found "Client Review Required"/
    );
    assert.equal(getSheetsReadCount(), 1);
});

test('warns on a Core Journeys mismatch and still allows the save', async () => {
    clearHeaderCache();
    resetSheetsReadCount();
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(' '));
    setSheetsHttpForTests(async () => {
        const ranges = headerValues();
        ranges[1].values[0] = CORE_JOURNEYS.expectedHeaders.filter((name) => name !== 'Tier');
        return { data: { valueRanges: ranges } };
    });

    try {
        await assertWritableHeaders('sheet-1');
    } finally {
        console.warn = originalWarn;
    }
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Core Journeys: G: expected "Tier", found "Desktop \(1440x900\) Checked\?"/);
    assert.match(warnings[0], /Save is allowed/);
    assert.equal(getSheetsReadCount(), 1);
});

test('does not cache a header mismatch', async () => {
    clearHeaderCache();
    resetSheetsReadCount();
    setSheetsNowForTests(() => 5_000);
    let calls = 0;
    setSheetsHttpForTests(async () => {
        calls += 1;
        const ranges = headerValues();
        ranges[0].values[0][0] = 'Wrong';
        return { data: { valueRanges: ranges } };
    });

    await assert.rejects(() => assertWritableHeaders('sheet-1'), /Refusing to write/);
    await assert.rejects(() => assertWritableHeaders('sheet-1'), /Refusing to write/);
    assert.equal(calls, 2);
    assert.equal(getSheetsReadCount(), 2);
});

test('loads column B and owned cells in one batchGet', async () => {
    resetSheetsReadCount();
    const calls = [];
    setSheetsHttpForTests(async (config) => {
        calls.push(config);
        return {
            data: {
                valueRanges: [
                    { values: [['33']] },
                    { values: [['https://www.gaadibazaar.in/a']] },
                    { values: [['']] },
                    { values: [['']] },
                    { values: [['']] },
                    { values: [['']] },
                    { values: [['']] },
                    { values: [['']] },
                    { values: [['A banner was visible.']] }
                ]
            }
        };
    });

    const rows = await readFindingRows('sheet-1');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /values:batchGet$/);
    const ranges = calls[0].params.ranges.map((range) => range.split('!')[1]);
    assert.deepEqual(ranges, ['A5:A', 'B5:B', 'C5:C', 'E5:E', 'H5:H', 'I5:I', 'J5:J', 'K5:K', 'L5:L']);
    assert.equal(rows.length, 1);
    assert.equal(rows[0][0], '33');
    assert.equal(rows[0][1], 'https://www.gaadibazaar.in/a');
    assert.equal(rows[0][3], '');
    assert.equal(rows[0][11], 'A banner was visible.');
    assert.equal(getSheetsReadCount(), 1);
});

test('re-reads one finding row with batchGet', async () => {
    resetSheetsReadCount();
    const calls = [];
    setSheetsHttpForTests(async (config) => {
        calls.push(config);
        return { data: { valueRanges: [{ values: [['33', 'https://www.gaadibazaar.in/a']] }] } };
    });

    const row = await readFindingRow('sheet-1', 37);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /values:batchGet$/);
    assert.match(calls[0].params.ranges[0], /A37:L37$/);
    assert.equal(row[0], '33');
    assert.equal(getSheetsReadCount(), 1);
});

test('retries HTTP 429 and stops before a write', async () => {
    resetSheetsReadCount();
    const sleeps = [];
    const calls = [];
    let attempts = 0;
    setSheetsSleepForTests(async (ms) => {
        sleeps.push(ms);
    });
    setSheetsHttpForTests(async (config) => {
        calls.push(config);
        attempts += 1;
        if (String(config.url).includes('batchUpdate')) {
            throw new Error('write should not run');
        }
        if (attempts < 3) throw sheetsError(429);
        return { data: { valueRanges: [{ values: [['33']] }] } };
    });

    const row = await readFindingRow('sheet-1', 37);
    assert.equal(row[0], '33');
    assert.equal(calls.length, 3);
    assert.equal(sleeps.length, 2);
    assert.ok(sleeps.every((ms) => ms <= 32000));
    assert.ok(sleeps[1] >= sleeps[0]);
    assert.equal(calls.filter((config) => String(config.url).includes('batchUpdate')).length, 0);
    assert.equal(getSheetsReadCount(), 3);
});

test('returns the busy message after four 429s and does not write', async () => {
    resetSheetsReadCount();
    const calls = [];
    setSheetsSleepForTests(async () => {});
    setSheetsHttpForTests(async (config) => {
        calls.push(config.url);
        throw sheetsError(503);
    });

    await assert.rejects(() => readFindingRows('sheet-1'), { message: SHEETS_BUSY_MESSAGE });
    assert.equal(calls.length, 4);
    assert.equal(calls.filter((url) => url.includes('batchUpdate')).length, 0);
    assert.equal(getSheetsReadCount(), 4);
});

test('does not retry a non-retryable Sheets error', async () => {
    resetSheetsReadCount();
    let calls = 0;
    const sleeps = [];
    setSheetsSleepForTests(async (ms) => {
        sleeps.push(ms);
    });
    setSheetsHttpForTests(async () => {
        calls += 1;
        throw sheetsError(400);
    });

    await assert.rejects(() => readFindingRow('sheet-1', 37), /Google Sheets request failed/);
    assert.equal(calls, 1);
    assert.equal(sleeps.length, 0);
});
