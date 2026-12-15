const test = require('node:test');
const assert = require('node:assert/strict');
const {
    canonicaliseUrl,
    formatScreenshotFilename,
    formatScreenshotTime,
    writtenPattern
} = require('../../shared/canonicalUrl');

const istMorning = new Date('2026-12-02T06:04:00.000Z');

test('canonicalises host, hash, tracking params, order, and trailing slash', () => {
    const messy = 'https://Example.com/a/b/?utm_source=x&fbclid=1&gclid=2&msclkid=3&session=abc&token=t&b=2&a=1#section';
    const plain = 'https://example.com/a/b?a=1&b=2';
    assert.equal(canonicaliseUrl(messy), plain);
    assert.equal(canonicaliseUrl('https://WWW.Gaadibazaar.in/'), 'https://www.gaadibazaar.in');
    assert.equal(canonicaliseUrl('https://www.gaadibazaar.in'), canonicaliseUrl('https://www.gaadibazaar.in/'));
    assert.equal(canonicaliseUrl('not a url'), null);
});

test('writes Potential for Low and Medium confidence and the plain pattern for High', () => {
    assert.equal(writtenPattern('Nagging', 'Low'), 'Potential Nagging');
    assert.equal(writtenPattern('Nagging', 'Medium'), 'Potential Nagging');
    assert.equal(writtenPattern('Rogue Malware', 'High'), 'Rogue Malware');
    assert.throws(() => writtenPattern('Forced continuity', 'High'), /13 SOP patterns/);
});

test('formats the IST screenshot time and filename from the same instant', () => {
    assert.equal(formatScreenshotTime(istMorning), '11.34 am - 2/12/2026');
    assert.equal(formatScreenshotFilename('4', istMorning), '004_20261202-113400.png');
    assert.equal(formatScreenshotFilename('1000', istMorning), '1000_20261202-113400.png');
    assert.equal(formatScreenshotTime(new Date('2026-12-01T18:30:00.000Z')), '12.00 am - 2/12/2026');
});
