(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.LucidFlowSession = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function captureStillBound(stored, senderTabId, currentUrl) {
        if (!stored || senderTabId == null || !currentUrl) return false;
        return stored.id === senderTabId && stored.url === currentUrl;
    }

    function redactDiagnostic(message) {
        return String(message || '').replace(/https?:\/\/\S+/gi, (found) => {
            try {
                const url = new URL(found);
                return url.origin + url.pathname;
            } catch (error) {
                return '[url]';
            }
        }).slice(0, 300);
    }

    return {
        captureStillBound,
        redactDiagnostic
    };
}));
