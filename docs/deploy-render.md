# Deploy LucidFlow on Render

Use a Render Web Service with the root directory set to `backend`.

## Commands

- Build command: `npm install`
- Start command: `npm start`
- The process listens on `process.env.PORT`. Locally, with `PORT` unset, it falls back to port 5000.

## Environment variable names

Set these on the Render service. Do not commit values.

- `PORT` (Render sets this)
- `LUCIDFLOW_API_KEY`
- `EXTENSION_ORIGIN` (one origin, or several separated by commas)
- `GOOGLE_SHEET_ID`
- `GOOGLE_SHEET_NAME`
- `GOOGLE_SERVICE_ACCOUNT_JSON` (preferred on Render) or both `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_PRIVATE_KEY`
- `ODOO_URL`
- `ODOO_DB`
- `ODOO_USERNAME`
- `ODOO_API_KEY`
- `KNOWLEDGE_ARTICLE_URL`
- `ODOO_DISABLED` (optional; set to `1` to skip Odoo)

## Service-account JSON

Paste the whole service-account JSON file as the single value of `GOOGLE_SERVICE_ACCOUNT_JSON`. Keep it as one line. The backend reads `client_email` and `private_key` from that JSON. You do not also need `GOOGLE_SERVICE_ACCOUNT_EMAIL` or `GOOGLE_PRIVATE_KEY` when the JSON variable is set.

## Extension

In `background.js`, replace `https://YOUR-SERVICE.onrender.com` with the Render URL. Use the same host in `manifest.json` `host_permissions`. Reload the extension, enter `LUCIDFLOW_API_KEY` once in the form, and confirm `GET /health` returns `{"ok":true}`.

## Rollback

In the Render dashboard, open the service, then Deploys, and choose Rollback on the last good deploy. That restores the previous build and the previous start command. Environment variables stay as they are unless you change them. After a rollback, reload the extension if the API shape changed.
