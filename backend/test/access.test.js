'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const { allowedOrigins, apiKeyMatches, originAllowed, requireApiKey } = require('../access');

test('accepts several comma-separated extension origins', () => {
    const raw = 'chrome-extension://aaaa, chrome-extension://bbbb';
    assert.deepEqual(allowedOrigins(raw), ['chrome-extension://aaaa', 'chrome-extension://bbbb']);
    assert.equal(originAllowed('chrome-extension://bbbb', raw), true);
    assert.equal(originAllowed('https://evil.example', raw), false);
    assert.equal(originAllowed(undefined, raw), true);
});

test('compares the API key without accepting a missing or wrong value', () => {
    assert.equal(apiKeyMatches('correct-key', 'correct-key'), true);
    assert.equal(apiKeyMatches('wrong-key', 'correct-key'), false);
    assert.equal(apiKeyMatches('', 'correct-key'), false);
    assert.equal(apiKeyMatches('correct-key', ''), false);
});

test('GET /health is open and protected routes return 401 without the key', async () => {
    process.env.LUCIDFLOW_API_KEY = 'correct-key';
    const app = express();
    app.get('/health', (req, res) => res.status(200).json({ ok: true }));
    app.get('/open-rows', requireApiKey, (req, res) => res.json({ rows: [] }));
    app.post('/save-finding', requireApiKey, (req, res) => res.json({ success: true }));
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;
    try {
        const health = await fetch(base + '/health');
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { ok: true });
        const missing = await fetch(base + '/open-rows');
        assert.equal(missing.status, 401);
        const wrong = await fetch(base + '/save-finding', {
            method: 'POST',
            headers: { 'X-LucidFlow-Key': 'wrong-key', 'Content-Type': 'application/json' },
            body: '{}'
        });
        assert.equal(wrong.status, 401);
        const ok = await fetch(base + '/open-rows', { headers: { 'X-LucidFlow-Key': 'correct-key' } });
        assert.equal(ok.status, 200);
    } finally {
        await new Promise((resolve) => server.close(resolve));
        delete process.env.LUCIDFLOW_API_KEY;
    }
});
