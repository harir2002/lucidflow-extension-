# Odoo staging quick test 20261210-1452

Article 2030, title "testing", one authorized write. Sheet id prefix 1INCSI. Odoo enabled.

| Step | Expected | Actual | HTTP | PASS/FAIL | Time IST |
| --- | --- | --- | --- | --- | --- |
| O1 save | HTTP 200; sheet written; attachment name equals column J; article 2030 appended; size matches the PNG | row=37 C=2 E=False Urgency I=Yes J=033_20261210-145205.png K=2.52 pm - 10/12/2026 attachmentId=15347 attachmentName=033_20261210-145205.png file_size=70 appended=true body={"success":true,"findingId":"33","screenshotFilename":"033_20261210-145205.png","screenshotTime":"2.52 pm - 10/12/2026","worksheet":"Findings Register","row":37,"attachmentId":1534 | 200 | PASS | 14:52:12 |
| O1 repeat | 409 This URL already has a finding; no new attachment; article body unchanged | This URL already has a finding. Ask the lead how to log a second finding.; newAttachments=; rowUnchanged=true; bodyUnchanged=true | 409 | PASS | 14:52:16 |

## Cleanup

attachment 15347 stillPresent=no

article 2030 body restored=true

cleared 'Findings Register'!C37, 'Findings Register'!E37, 'Findings Register'!I37, 'Findings Register'!J37, 'Findings Register'!K37, 'Findings Register'!L37 ownedEmpty=true

## If Odoo is unreachable

The sheet write at backend/server.js:270-274 finishes first. The Odoo calls start at backend/server.js:291. If those calls throw, backend/server.js:324-331 returns HTTP 200 with success true, partial true, and a warning that the sheet row was saved and Odoo was not updated. The PNG is not written to the sheet. It is kept only if ir.attachment create at backend/server.js:299-305 succeeded before the failure. If Odoo is unreachable before that create, the image bytes are not stored anywhere.
