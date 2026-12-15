# LucidFlow 1.3.0 staging2 check

Process sheet prefix: 1BZGc9
Override beats .env: yes (`check:sheets` printed sheetId=1BZGc9, not 14Qw6F).
Part B: not run. No sheet writes. No Odoo writes. No backup, because no write was attempted.

## Part A

| Check | Expected | Actual | Result |
| --- | --- | --- | --- |
| Access | service account can read | PASS TOKEN | PASS |
| Sheet id prefix | 1BZGc9 | 1BZGc9 | PASS |
| Title | contains STAGING | Gaadibazaar-LucidFlow-V1-TESTING | FAIL |
| Tabs | Scope, Summary & KPIs / Core Journeys / Page-Wise Audit / Findings Register | those four tabs, none missing | PASS |
| Row 4 headers | PASS on all three tabs | not reached | not run |
| preseeded / alreadyFilled | reported | not reached | not run |

`npm run check:sheets` stopped at `backend/scripts/check-sheets-connection.js` on the title gate:

`FAIL METADATA: title="Gaadibazaar-LucidFlow-V1-TESTING" | expectedTitle="Gaadibazaar-LucidFlow-V1-STAGING"`

## Part B

Not run.

## Cleanup

Nothing was written, so nothing was removed.

READY FOR PRODUCTION: NO
The new workbook title is Gaadibazaar-LucidFlow-V1-TESTING. The required title must contain STAGING. Header counts and the save tests were not run.
