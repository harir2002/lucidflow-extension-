# LucidFlow 1.3.0 staging2 test

Process sheet prefix: 1BZGc9
Override beats .env: yes
Part A: PASS title Gaadibazaar-LucidFlow-V1-STAGING, four tabs, headers PASS, preseeded=1720 alreadyFilled=30
Backup: odoo-article-2030-backup-20261211-0759.html
Real server boot: started

| Test | Expected | Actual | HTTP | Row | Result | Time IST |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | one open row | [{"findingId":"33","rowNumber":37}] | 200 | 37 | PASS | 11/12/2026, 07:59:54 |
| S2 | 200 owned cells, filename, attachment, article | file 033_20261211-075955.png attachment 033_20261211-075955.png | 200 | 37 | PASS | 11/12/2026, 08:00:00 |
| S3 | saved ID absent | [] | 200 | 37 | PASS | 11/12/2026, 08:00:00 |
| S4 | both listed, only second written | listed 351,1582 | 200 | 355,1586 | PASS | 11/12/2026, 08:00:11 |
| S5 | 404 nothing written | "No Findings Register row matches this Finding ID and URL." | 404 | 38 | PASS | 11/12/2026, 08:00:13 |
| S6 | 409 nothing new | "This URL already has a finding. Ask the lead how to log a second finding." | 409 | 37 | PASS | 11/12/2026, 08:00:13 |
| S7 | empty list and 404 | open 0 | 200/404 | - | PASS | 11/12/2026, 08:00:15 |
| S8 | Potential for Low/Medium, plain High, I Yes | low Potential False Urgency med Potential Nagging high Nagging | 200/200 | 38,39 | PASS | 11/12/2026, 08:00:21 |
| S9 | no CORS header, 400s | origin absent | 200/400/400/400 | 40 | PASS | 11/12/2026, 08:00:22 |
| S11 | open-rows 1 read, save 3 reads | open 1 save 3 | 200 | - | PASS | 11/12/2026, 08:00:22 |
| S10 | 200 partial true after sheet write | Saved to Google Sheets row 40, but Odoo Knowledge was not updated: Mock article write failed | 200 | 40 | PASS | 11/12/2026, 08:00:27 |

## S12

npm test exit 0

## Cleanup

Rows cleared (C E I J K L): 37 empty, 38 empty, 39 empty, 40 empty, 355 empty, 1586 empty
Attachments deleted: 15353, 15354, 15355, 15356
Article 2030 restored: yes

## S10 PNG

The sheet write finishes at backend/server.js:308. The PNG is created as ir.attachment at backend/server.js:338, then the mock rejects knowledge.article write at backend/server.js:352. The catch at backend/server.js:363 returns HTTP 200 partial:true and does not unlink that attachment. There is no failed-uploads store. content.js:662 shows the warning and does not retry. On this run the attachment existed only on the local mock (id 990130), not in Odoo.

## S11 busy mock

Live Google was not sent a synthetic 429. Unit tests "retries HTTP 429 and stops before a write" and "returns the busy message after four 429s and does not write" cover backoff and "Google Sheets is busy, try again in a minute" with no batchUpdate.

READY FOR PRODUCTION: NO
staging2 S1–S12 passed and cleanup was confirmed. EXTENSION_ORIGIN is unset, so a browser save is rejected.
