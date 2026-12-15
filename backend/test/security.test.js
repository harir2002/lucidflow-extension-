const test = require('node:test');
const assert = require('node:assert/strict');
const { captureStillBound, redactDiagnostic } = require('../../shared/captureSession');

test('capture stays bound only while the clicked tab and URL are unchanged', () => {
    const stored = { id: 7, windowId: 2, url: 'https://www.gaadibazaar.in/cars' };
    assert.equal(captureStillBound(stored, 7, stored.url), true);
    assert.equal(captureStillBound(stored, 8, stored.url), false);
    assert.equal(captureStillBound(stored, 7, stored.url + '?utm_source=x'), false);
    assert.equal(captureStillBound(null, 7, stored.url), false);
});

test('diagnostics drop query strings', () => {
    assert.equal(
        redactDiagnostic('Failed on https://shop.example/cars?otp=123&token=abc today'),
        'Failed on https://shop.example/cars today'
    );
});
