# LucidFlow 1.3.0 staging2 check

Process sheet prefix: 1BZGc9
Override beats .env: yes (`check:sheets` printed sheetId=1BZGc9, not 14Qw6F).
Part B: not run. No sheet writes. No Odoo writes. No backup, because no write was attempted.

## Part A

| Check | Expected | Actual | Result |
| --- | --- | --- | --- |
| Access | service account can read | PASS TOKEN | PASS |
| Sheet id prefix | 1BZGc9 | 1BZGc9 | PASS |
| Title | Gaadibazaar-LucidFlow-V1-STAGING | aadibazaar-LucidFlow-V1-STAGING | FAIL |
| Tabs | Scope, Summary & KPIs / Core Journeys / Page-Wise Audit / Findings Register | those four tabs, none missing | PASS |
| Row 4 headers | PASS on all three tabs | not reached | not run |
| preseeded / alreadyFilled | reported | not reached | not run |

`npm run check:sheets` stopped at `backend/scripts/check-sheets-connection.js:158` (`title === EXPECTED_TITLE`):

`FAIL METADATA: title="aadibazaar-LucidFlow-V1-STAGING" | expectedTitle="Gaadibazaar-LucidFlow-V1-STAGING"`

The live title contains STAGING, and it is missing the leading G of Gaadibazaar.

## Part B

Not run.

## Cleanup

Nothing was written, so nothing was removed.

READY FOR PRODUCTION: NO
The workbook title is aadibazaar-LucidFlow-V1-STAGING. check:sheets requires an exact match to Gaadibazaar-LucidFlow-V1-STAGING. Header counts and the save tests were not run.
