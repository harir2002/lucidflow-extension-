const SCOPE_TAB = {
    name: 'Scope, Summary & KPIs',
    headerRow: null,
    firstDataRow: null,
    expectedHeaders: null,
    write: 'none'
};

const CORE_JOURNEYS = {
    name: 'Core Journeys',
    headerRow: 4,
    firstDataRow: 5,
    write: 'none',
    expectedHeaders: [
        'Journey ID',
        'Journey Name',
        'Clean Entry URL/App Screenshot',
        'Dark Pattern URL',
        'Steps Tested',
        'Template',
        'Tier',
        'Desktop (1440x900) Checked?',
        'Mobile (390x844) Checked?',
        'Stop Point (Safety Gate)',
        'Owner',
        'Work Status',
        'Assessment Result'
    ]
};

const PAGE_WISE_AUDIT = {
    name: 'Page-Wise Audit',
    headerRow: 4,
    firstDataRow: 5,
    write: 'none',
    expectedHeaders: [
        'S.No.',
        'Clean Canonical URL',
        'Page / Template Name',
        'Priority Tier',
        'AI Pre-Screen Hints (AI_LEAD)',
        'Covered via Journey?',
        'Work Status',
        'Assessment Result',
        'Finding ID(s)',
        'Notes / Block or Exclusion Reason',
        'QA Verified'
    ]
};

const FINDINGS_REGISTER = {
    name: 'Findings Register',
    headerRow: 4,
    firstDataRow: 5,
    write: 'owned-columns',
    expectedHeaders: [
        'Finding ID',
        'Clean Canonical URL',
        'Page / Step',
        'Scope',
        'Pattern Category',
        'Rule ID',
        'Classification',
        'Severity',
        'Client Review Required',
        'Screenshot Filename(s)',
        'Time and Date of the Screenshot',
        'Raw Factual Observation',
        'Venkatesh comments',
        'Evidence-Led Finding',
        'Why This Matters',
        'Remediation Fix',
        'QA Verified',
        'Reported in PDF?'
    ],
    readOnlyKeys: {
        findingId: 'A',
        canonicalUrl: 'B'
    },
    ownedColumns: {
        pageStep: 'C',
        patternCategory: 'E',
        severity: 'H',
        clientReviewRequired: 'I',
        screenshotFilename: 'J',
        screenshotTime: 'K',
        rawObservation: 'L'
    }
};

module.exports = {
    SCOPE_TAB,
    CORE_JOURNEYS,
    PAGE_WISE_AUDIT,
    FINDINGS_REGISTER
};
