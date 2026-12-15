(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.LucidFlowSeverity = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    const SEVERITY = ['HIGH/CRITICAL', 'MEDIUM', 'LOW'];

    function severityError(value) {
        if (!SEVERITY.includes(value)) {
            return 'Severity must be one of: HIGH/CRITICAL, MEDIUM, LOW.';
        }
        return null;
    }

    return { SEVERITY, severityError };
}));
