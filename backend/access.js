'use strict';

const crypto = require('crypto');

function allowedOrigins(raw) {
    return String(raw || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

function originAllowed(origin, raw) {
    if (!origin) return true;
    return allowedOrigins(raw).includes(origin);
}

function apiKeyMatches(provided, expected) {
    const got = Buffer.from(String(provided || ''), 'utf8');
    const want = Buffer.from(String(expected || ''), 'utf8');
    if (!expected || got.length !== want.length) {
        crypto.timingSafeEqual(Buffer.alloc(32), Buffer.alloc(32));
        return false;
    }
    return crypto.timingSafeEqual(got, want);
}

function requireApiKey(req, res, next) {
    const expected = process.env.LUCIDFLOW_API_KEY || '';
    const provided = req.get('X-LucidFlow-Key') || '';
    if (!apiKeyMatches(provided, expected)) {
        return res.status(401).json({ error: 'Unauthorized.' });
    }
    return next();
}

module.exports = {
    allowedOrigins,
    apiKeyMatches,
    originAllowed,
    requireApiKey
};
