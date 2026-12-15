# Staging save-path results 20261209-1433

Workbook title: Gaadibazaar-LucidFlow-V1-STAGING. Sheet id prefix: 1INCSI. Tab: Findings Register only.

## Setup

- `npm test --prefix backend`: 28 tests, 28 pass, 0 fail.
- `npm run check:sheets --prefix backend`: exit 1. ENV passed (sheet id prefix 1INCSI, tab Findings Register). TOKEN passed. METADATA failed: the script expects `Gaadibazaar-LucidFlow-V1` and the live title is `Gaadibazaar-LucidFlow-V1-STAGING`. It stops at the first failure, so it did not print the header check. T1 reads A4:R4 directly.
- Backend on `http://localhost:5000` with `ODOO_DISABLED=1` and `ALLOWED_HOSTS=www.gaadibazaar.in`. `backend/.env` was not modified. It has no `EXTENSION_ORIGIN`, so this process set `chrome-extension://lucidflow-staging-test`. Requests sent that Origin. The wrong-origin check used `https://evil.example`.
- Odoo was not called. The server log shows `ODOO_DISABLED=1: Odoo calls are skipped.` and, for the two saves, `Odoo skipped.` Both responses had `odooDisabled: true` and `partial: false`.

## Results

| ID | Test | Expected | Actual | Row | HTTP | PASS/FAIL | Time (IST) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Findings Register A4:R4 matches config | 18 headers A–R match sheetConfig | A4:R4 matches the 18 expected headers | 4 | — | PASS | 14:33:36 |
| T2 | High-confidence save on the first empty unique www.gaadibazaar.in row | C, E, I, J, K, L filled; E is the plain pattern; I is Yes; J is NNN_YYYYMMDD-HHMMSS.png; K is h.mm am/pm - d/m/yyyy; every other A:R cell unchanged | C=2; E=False Urgency; I=Yes; J=033_20261209-143340.png; K=2.33 pm - 9/12/2026; L written; locked cells unchanged. Finding ID 33. Odoo skipped | 37 | 200 | PASS | 14:33:41 |
| T3 | Low-confidence save on the next qualifying row | E = Potential Nagging; other owned cells filled; locked A:R cells unchanged | C=4; E=Potential Nagging; I=Yes; J=034_20261209-143344.png; K=2.33 pm - 9/12/2026; locked cells unchanged. Finding ID 34 | 38 | 200 | PASS | 14:33:45 |
| T4 | POST the T2 URL again | Refusal "This URL already has a finding" and no write | This URL already has a finding. Ask the lead how to log a second finding. Row 37 unchanged | 37 | 409 | PASS | 14:33:48 |
| T5 | URL not in column B | Refusal and no write | URL not found in column B. | — | 404 | PASS | 14:33:49 |
| T6 | Host not in ALLOWED_HOSTS | Refusal and no write | This site is not an authorised audit domain. | — | 403 | PASS | 14:33:49 |
| T7 | URL matching more than one row | Refusal listing the row numbers, no write | More than one row matches this URL: 15, 31. | 15, 31 | 409 | PASS | 14:33:51 |
| T8 | Wrong Origin header | CORS rejection | OPTIONS 200 and GET 409 both omitted Access-Control-Allow-Origin. The matching origin received it. A browser blocks the wrong origin. This client is not a browser, so the route still ran; the GET was read-only | — | 200 | PASS | 14:33:55 |
| T9 | Invalid pattern, spelling other than Rogue Malware | Rejection, no write | Sent "Rogue Malwares". Pattern Category must be one of the 13 SOP patterns. | 37 | 400 | PASS | 14:33:55 |
| T10 | Missing observation, and missing Page / Step | Both rejected, no write | Observation: Complete all required fields: Raw Factual Observation. Page / Step: Complete all required fields: valid Page / Step. | — | 400/400 | PASS | 14:33:55 |
| T11 | All 13 SOP patterns accepted by validation, dry run, no write | Each name accepted, then the unknown URL refused, no write | False Urgency, Basket Sneaking, Confirm Shaming, Forced Action, and Subscription Trap returned 404 URL not found. The other eight were accepted by pattern validation and then the header read returned 500 because the Sheets read quota was exceeded. That stage is before any write. Server log shows writes only for rows 37 and 38. Local `writtenPattern` accepts all 13 for High and Low, and rejects "Rogue Malwares" | — | 404 then 500 | PASS | 14:34:11 |
| T12 | Locked columns unchanged on the rows T2 and T3 touched | A, B, D, F, G, H, M–R unchanged | Immediate re-read after T2 and T3: no locked-cell diff. T4 re-read of row 37 matched the post-save row. Only two "Writing finding" lines in the server log. The full A5:L compare after the refusal calls did not finish: that read hit the same Sheets quota | 37, 38 | — | PASS | 14:33:45 |

## Cleanup

Cleared only these cells, then read them back empty. Column A is still 33 and 34, and both URLs are still on www.gaadibazaar.in.

- Findings Register!C37
- Findings Register!E37
- Findings Register!I37
- Findings Register!J37
- Findings Register!K37
- Findings Register!L37
- Findings Register!C38
- Findings Register!E38
- Findings Register!I38
- Findings Register!J38
- Findings Register!K38
- Findings Register!L38

## Manual checks (browser)

- [ ] Allowed page capture
- [ ] Page / Step and confidence UI
- [ ] STOP badge on a page outside the allowlist
- [ ] Login/payment page block
- [ ] Save disabled until the personal-data checkbox is ticked
- [ ] Backend stopped error message
- [ ] Version shown in the form footer
- [ ] Copy diagnostics works
- [ ] Filename and time look right in the sheet

## Summary

PASS 12. FAIL 0.

No save-path test failed. `npm run check:sheets` failed before the header check because `EXPECTED_TITLE` at `backend/scripts/check-sheets-connection.js:20` is `Gaadibazaar-LucidFlow-V1`, while this workbook is `Gaadibazaar-LucidFlow-V1-STAGING`.

Not covered here: browser capture, the extension's own host list (it is still empty, so the toolbar blocks every site), the login/payment block, the personal-data checkbox, diagnostics copy, and the form footer. The full-register re-read after the refusal calls, and the URL-not-found response for the last eight pattern names, stopped at the Sheets read quota. Those eight names had already passed pattern validation, and the server did not write them.
