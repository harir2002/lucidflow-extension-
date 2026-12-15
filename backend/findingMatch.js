const { canonicaliseUrl } = require('../shared/canonicalUrl');
const { FINDINGS_REGISTER } = require('./sheetConfig');

const OWNED_INDEX = {
    C: 2,
    E: 4,
    H: 7,
    I: 8,
    J: 9,
    K: 10,
    L: 11
};
const ALREADY_FILLED = 'This URL already has a finding. Ask the lead how to log a second finding.';

function cellText(row, index) {
    return row && row[index] != null ? String(row[index]).trim() : '';
}

function columnLetter(index) {
    let number = index + 1;
    let letters = '';
    while (number > 0) {
        const remainder = (number - 1) % 26;
        letters = String.fromCharCode(65 + remainder) + letters;
        number = Math.floor((number - 1) / 26);
    }
    return letters;
}

function rowHasOwnedData(row) {
    return Object.values(FINDINGS_REGISTER.ownedColumns).some((letter) => cellText(row, OWNED_INDEX[letter]));
}

function headerMismatches(actual, expected) {
    const mismatches = [];
    const width = Math.max((actual || []).length, expected.length);
    for (let index = 0; index < width; index += 1) {
        const found = actual && actual[index] != null ? String(actual[index]).trim() : '';
        const wanted = expected[index] || '';
        if (found !== wanted) {
            mismatches.push({
                column: columnLetter(index),
                expected: wanted,
                found
            });
        }
    }
    return mismatches;
}

function headerRefusal(tabName, mismatches) {
    if (!mismatches.length) return null;
    const detail = mismatches.map((item) => (
        `${item.column}: expected "${item.expected}", found "${item.found}"`
    )).join('; ');
    return `Sheet headers do not match the expected layout. Refusing to write. ${tabName}: ${detail}`;
}

const ID_URL_MISSING = 'No Findings Register row matches this Finding ID and URL.';
const ID_URL_SEVERAL = 'More than one row matches this Finding ID and URL.';

function matchStatusCode(error) {
    if (error === 'URL not found in column B.' || error === ID_URL_MISSING) return 404;
    return 409;
}

function rowsMatchingUrl(rows, pageUrl, firstRowNumber) {
    const wanted = canonicaliseUrl(pageUrl);
    if (!wanted) return { error: 'Page URL must be a valid HTTP or HTTPS URL.' };
    const matches = [];
    (rows || []).forEach((row, index) => {
        const stored = canonicaliseUrl(cellText(row, 1));
        if (stored && stored === wanted) {
            matches.push({
                rowNumber: firstRowNumber + index,
                row,
                findingId: cellText(row, 0)
            });
        }
    });
    return { matches };
}

function openFindingRows(rows, pageUrl, firstRowNumber = FINDINGS_REGISTER.firstDataRow) {
    const found = rowsMatchingUrl(rows, pageUrl, firstRowNumber);
    if (found.error) return found;
    return {
        rows: found.matches
            .filter((item) => !rowHasOwnedData(item.row))
            .map((item) => ({ findingId: item.findingId, rowNumber: item.rowNumber }))
    };
}

function matchFindingById(rows, pageUrl, findingId, firstRowNumber = FINDINGS_REGISTER.firstDataRow) {
    const id = String(findingId == null ? '' : findingId).trim();
    if (!id) return { error: 'Finding ID is required.' };
    const found = rowsMatchingUrl(rows, pageUrl, firstRowNumber);
    if (found.error) return found;
    const matches = found.matches.filter((item) => item.findingId === id);
    if (!matches.length) return { error: ID_URL_MISSING };
    if (matches.length > 1) return { error: ID_URL_SEVERAL };
    if (rowHasOwnedData(matches[0].row)) return { error: ALREADY_FILLED };
    return { match: matches[0] };
}

function matchFindingRows(rows, pageUrl, firstRowNumber = FINDINGS_REGISTER.firstDataRow) {
    const wanted = canonicaliseUrl(pageUrl);
    if (!wanted) return { error: 'Page URL must be a valid HTTP or HTTPS URL.' };

    const matches = [];
    (rows || []).forEach((row, index) => {
        const stored = canonicaliseUrl(cellText(row, 1));
        if (stored && stored === wanted) {
            matches.push({
                rowNumber: firstRowNumber + index,
                row,
                findingId: cellText(row, 0)
            });
        }
    });

    if (!matches.length) return { error: 'URL not found in column B.' };
    if (matches.length > 1) {
        return { error: `More than one row matches this URL: ${matches.map((item) => item.rowNumber).join(', ')}.` };
    }
    if (rowHasOwnedData(matches[0].row)) return { error: ALREADY_FILLED };
    return { match: matches[0] };
}

function findPatternDuplicates(rows, pageUrl, pattern, firstRowNumber = FINDINGS_REGISTER.firstDataRow) {
    const wanted = canonicaliseUrl(pageUrl);
    if (!wanted || !pattern) return [];
    const hits = [];
    (rows || []).forEach((row, index) => {
        if (!rowHasOwnedData(row)) return;
        const stored = canonicaliseUrl(cellText(row, 1));
        if (stored === wanted && cellText(row, OWNED_INDEX.E) === pattern) hits.push(firstRowNumber + index);
    });
    return hits;
}

module.exports = {
    ID_URL_MISSING,
    ID_URL_SEVERAL,
    ALREADY_FILLED,
    cellText,
    columnLetter,
    findPatternDuplicates,
    headerMismatches,
    headerRefusal,
    matchFindingById,
    matchFindingRows,
    matchStatusCode,
    openFindingRows,
    rowHasOwnedData
};
