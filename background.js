importScripts('shared/captureSession.js');

const { captureStillBound, redactDiagnostic } = globalThis.LucidFlowSession;
const BACKEND_URL = 'https://YOUR-SERVICE.onrender.com';
const ATTEMPT_MS = 20000;
const RETRY_WAIT_MS = 20000;
const WAKE_MESSAGE = 'Server is waking up, retry in a minute';
const diagnostics = [];
let armedTab = null;

function recordError(message) {
    diagnostics.push({ time: new Date().toISOString(), message: redactDiagnostic(message) });
    if (diagnostics.length > 50) diagnostics.shift();
}

function showRefusal(message) {
    armedTab = null;
    recordError(message);
    chrome.action.setBadgeText({ text: 'STOP' });
    chrome.action.setBadgeBackgroundColor({ color: '#b42318' });
    chrome.action.setTitle({ title: message });
}

function clearRefusal() {
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setTitle({ title: 'Capture Dark Pattern' });
}

chrome.action.onClicked.addListener((tab) => {
    if (!tab || !tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
        showRefusal('Cannot capture this page.');
        return;
    }
    armedTab = { id: tab.id, windowId: tab.windowId, url: tab.url };
    clearRefusal();
    chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['shared/canonicalUrl.js', 'shared/severity.js', 'content.js']
    });
});

function readApiKey() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['lucidflowApiKey'], (items) => {
            resolve(items && items.lucidflowApiKey ? String(items.lucidflowApiKey) : '');
        });
    });
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOnce(path, options, key) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_MS);
    try {
        const response = await fetch(BACKEND_URL + path, {
            ...options,
            headers: { ...(options.headers || {}), 'X-LucidFlow-Key': key },
            signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, data };
    } catch (error) {
        if (error && error.name === 'AbortError') return { timedOut: true };
        const message = error.message || 'Could not reach the backend.';
        recordError(message);
        return { ok: false, status: 0, data: { error: message } };
    } finally {
        clearTimeout(timer);
    }
}

async function backendFetch(path, options, tabId) {
    const key = await readApiKey();
    if (!key) {
        return { ok: false, status: 401, data: { error: 'Enter the backend key once, then try again.' } };
    }
    const first = await fetchOnce(path, options || {}, key);
    if (!first.timedOut) return first;
    if (tabId) {
        chrome.tabs.sendMessage(tabId, { action: 'serverStatus', message: WAKE_MESSAGE });
    }
    recordError(WAKE_MESSAGE);
    await sleep(RETRY_WAIT_MS);
    const second = await fetchOnce(path, options || {}, key);
    if (second.timedOut) {
        return { ok: false, status: 0, data: { error: WAKE_MESSAGE } };
    }
    return second;
}

function fromArmedTab(sender) {
    return Boolean(sender && sender.id === chrome.runtime.id && sender.tab && armedTab && sender.tab.id === armedTab.id);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!sender || sender.id !== chrome.runtime.id || !request || !request.action) return;
    if (request.action === 'getApiKey') {
        readApiKey().then((key) => sendResponse({ hasKey: Boolean(key) }));
        return true;
    }
    if (request.action === 'saveApiKey') {
        const key = String(request.key || '').trim();
        if (!key) {
            sendResponse({ ok: false });
            return;
        }
        chrome.storage.local.set({ lucidflowApiKey: key }, () => sendResponse({ ok: true }));
        return true;
    }
    if (request.action === 'getDiagnostics') {
        sendResponse({ diagnostics: diagnostics.slice() });
        return;
    }
    if (request.action === 'recordDiagnostic') {
        if (fromArmedTab(sender)) recordError(String(request.message || ''));
        return;
    }
    if (!fromArmedTab(sender)) {
        if (request.action === 'captureTab' || request.action === 'lookupFinding' || request.action === 'saveFinding') {
            const message = 'Capture was refused because it is not the tab that was clicked.';
            recordError(message);
            sendResponse({ ok: false, status: 403, data: { error: message }, error: message });
        }
        return;
    }
    if (request.action === 'captureTab') {
        chrome.tabs.get(sender.tab.id, (current) => {
            if (chrome.runtime.lastError || !captureStillBound(armedTab, sender.tab.id, current && current.url)) {
                const message = 'Capture was refused because the tab URL changed.';
                recordError(message);
                sendResponse({ error: message });
                return;
            }
            chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }, (dataUrl) => {
                if (chrome.runtime.lastError || !dataUrl) {
                    const message = 'Could not capture the tab.';
                    recordError(message);
                    sendResponse({ error: message });
                    return;
                }
                sendResponse({ image: dataUrl });
            });
        });
        return true;
    }
    if (request.action === 'lookupFinding') {
        const url = encodeURIComponent(request.url || '');
        backendFetch('/open-rows?url=' + url, { cache: 'no-store' }, sender.tab.id).then(sendResponse);
        return true;
    }
    if (request.action === 'saveFinding') {
        backendFetch('/save-finding', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request.body || {})
        }, sender.tab.id).then((result) => sendResponse(result));
        return true;
    }
});
