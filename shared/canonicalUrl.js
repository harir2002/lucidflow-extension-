(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.LucidFlowUrl = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const PATTERNS = [
        'False Urgency',
        'Basket Sneaking',
        'Confirm Shaming',
        'Forced Action',
        'Subscription Trap',
        'Interface Interference',
        'Bait and Switch',
        'Drip Pricing',
        'Disguised Advertisement',
        'Nagging',
        'Trick Question',
        'SaaS Billing',
        'Rogue Malware'
    ];
    const STRIPPED_PARAMS = [
        'fbclid',
        'gclid',
        'msclkid',
        'session',
        'sessionid',
        'session_id',
        'sessid',
        'sid',
        'phpsessid',
        'jsessionid',
        'token',
        'access_token',
        'refresh_token',
        'id_token',
        'auth_token'
    ];

    function isStrippedParam(name) {
        const key = String(name).toLowerCase();
        return key.startsWith('utm_') || STRIPPED_PARAMS.indexOf(key) !== -1;
    }

    function canonicaliseUrl(value) {
        let url;
        try {
            url = new URL(String(value).trim());
        } catch (error) {
            return null;
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

        let pathname = url.pathname || '/';
        if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
        if (pathname === '/') pathname = '';

        const kept = [];
        url.searchParams.forEach((paramValue, paramName) => {
            if (!isStrippedParam(paramName)) kept.push([paramName, paramValue]);
        });
        kept.sort((left, right) => {
            if (left[0] === right[0]) {
                if (left[1] === right[1]) return 0;
                return left[1] < right[1] ? -1 : 1;
            }
            return left[0] < right[0] ? -1 : 1;
        });
        const query = kept.length
            ? '?' + kept.map((pair) => encodeURIComponent(pair[0]) + '=' + encodeURIComponent(pair[1])).join('&')
            : '';
        const port = url.port ? ':' + url.port : '';
        return url.protocol + '//' + url.hostname.toLowerCase() + port + pathname + query;
    }

    function istParts(date) {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Kolkata',
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        }).formatToParts(date);
        const value = (type) => parts.find((part) => part.type === type).value;
        return {
            year: value('year'),
            month: String(Number(value('month'))),
            day: String(Number(value('day'))),
            monthPadded: value('month'),
            dayPadded: value('day'),
            hour24: value('hour'),
            minute: value('minute'),
            second: value('second')
        };
    }

    function formatScreenshotTime(date) {
        const parts = istParts(date);
        let hour = Number(parts.hour24);
        const suffix = hour >= 12 ? 'pm' : 'am';
        hour = hour % 12;
        if (hour === 0) hour = 12;
        return hour + '.' + parts.minute + ' ' + suffix + ' - ' + parts.day + '/' + parts.month + '/' + parts.year;
    }

    function formatScreenshotFilename(findingId, date) {
        const parts = istParts(date);
        const id = String(findingId).trim();
        const prefix = /^\d+$/.test(id) && id.length < 3 ? id.padStart(3, '0') : id;
        return prefix + '_' + parts.year + parts.monthPadded + parts.dayPadded + '-' + parts.hour24 + parts.minute + parts.second + '.png';
    }

    function writtenPattern(pattern, confidence) {
        if (PATTERNS.indexOf(pattern) === -1) {
            throw new Error('Pattern Category must be one of the 13 SOP patterns.');
        }
        if (confidence === 'High') return pattern;
        if (confidence === 'Low' || confidence === 'Medium') return 'Potential ' + pattern;
        throw new Error('Confidence must be High, Medium, or Low.');
    }

    return {
        PATTERNS,
        canonicaliseUrl,
        formatScreenshotFilename,
        formatScreenshotTime,
        writtenPattern
    };
}));
