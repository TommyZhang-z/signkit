# SignKit

SignKit is a self-hosted PDF signing workspace built with Next.js and Convex. A sender can prepare requests in the browser or through the MCP endpoint at `/api/mcp`. Recipients review a PDF on their phone or computer and draw or type a signature.

## Using the workspace

1. Sign in with `SIGNKIT_OWNER_KEY`. Use the key for your own deployment.
2. Upload a PDF or choose **Use sample PDF**. Enter one recipient's name and email. Click a page to place each signature box and drag to reposition it.
3. Choose **Save draft**, **Send invitation** or turn off email and choose **Create signing link**. A request becomes read-only once activated. You can revoke a pending link.
4. The recipient uses a private 30-day link, reviews the document, accepts electronic signing and applies one signature to all fields. The sender can download both files and a JSON activity log.

Anyone holding the link can sign and access the completed PDF until expiry. The name and email come from the sender. There is no independent identity verification, certificate-based PDF signature, or third-party timestamp. Use a static, unencrypted PDF. Rewriting an existing digitally signed PDF may invalidate its signatures. The audit record contains timestamps and SHA-256 hashes and is editable by database administrators. Completed documents are retained in Convex.

Current limits are one workspace, one recipient per document, 20 MB, 200 pages, 40 boxes, and the latest 250 documents in the list.

## Agent access

The MCP server speaks stateless Streamable HTTP. Use a trusted client with `Authorization: Bearer <SIGNKIT_MCP_KEY>`. This key grants sender access to the workspace. Keep it out of prompts, checked-in configuration and logs. For Codex, export the key in the client process and replace the example host below with your own domain.

```toml
[mcp_servers.signkit]
url = "https://sign.example.com/api/mcp"
bearer_token_env_var = "SIGNKIT_MCP_KEY"
```

- Call `create_upload`, then POST binary PDF bytes with Content-Type application/pdf to the returned single-use URL. Pass the returned storageId and a title to `create_draft`.
- Use `prepare_draft` with the document id, version (latest updated timestamp), title, name, email and fields. Each field uses a one-indexed page and displayed page fractions measured from the top left. For example, `{"page":1,"x":0.1,"y":0.7,"w":0.28,"h":0.08}`.
- Review the prepared draft with the sender. Call `request_signature` with id, version, sendEmail and confirmed. Email delivery is a real side effect. Treat the returned URL as a credential.
- Use `list_documents`, `get_document`, `signing_link`, `send_reminder`, `revoke_request` and `download_signed_pdf` as needed. Only request a signing link when sharing it with its intended recipient. Download a completed file with an authenticated POST to `/api/download` using JSON `{"id":"..."}` and the same bearer key.

## Development and deployment

Use Node 24, npm and the Convex and Vercel CLIs. Run `npm ci` and `npx convex dev --once`. The postinstall script copies the matching PDF.js worker and resources into an ignored public directory. Convex provisions the URL in `.env.local`. Set APP_URL to http://localhost:3000 and add independent values for each SIGNKIT_* variable in [.env.example](.env.example). Generate each with `openssl rand -hex 32`.

```sh
npm run secrets -- --file .env.local SIGNKIT_SERVICE_KEY APP_URL
npm run dev
```

Vercel needs APP_URL (canonical origin without trailing slash), NEXT_PUBLIC_CONVEX_URL and the four SIGNKIT_* keys. Use different keys and Convex deployments for dev and production. Convex needs the matching SIGNKIT_SERVICE_KEY and APP_URL. Changing SIGNKIT_SIGNING_KEY invalidates sessions and signing links. Changing SIGNKIT_OWNER_KEY invalidates owner sessions.

Deploy backend changes using `npx convex deploy` before deploying the frontend. Git deployments of the frontend do not deploy Convex functions.

Keep credentials, signed PDFs, audit exports and signing links out of version control and public issue reports. Use synthetic documents for testing.

## Sync secrets to Convex

The [sync script](scripts/convex-secrets.mjs) reads dotenv files with Node's parseEnv. It checks all named variables first, passes each value through stdin to the installed CLI and prints names only. It overwrites the named variables one at a time. A failed sync can leave earlier writes in place. Rerun after correcting the issue. Omit --prod for development, or use --deployment NAME for a specific deployment.

```sh
npm run secrets -- --file .env.resend --prod --dry-run RESEND_API_KEY RESEND_FROM
npm run secrets -- --file .env.resend --prod RESEND_API_KEY RESEND_FROM
npm run secrets -- --file .env.production.local --prod SIGNKIT_SERVICE_KEY APP_URL
npx convex env list --prod --names-only
```

Store a sending-only API key and a verified sender in .env.resend. Keep this file private. [Resend's sending API](https://resend.com/docs/api-reference/emails/send-email) is called from a Convex action. Email can be disabled while links remain available.

For delivery tracking, register `https://<your-deployment>.convex.site/webhooks/resend` for email.delivered, email.bounced, email.complained and email.failed when a webhook slot is available. Save the corresponding [webhook signing secret](https://resend.com/docs/webhooks/verify-webhooks-requests) as RESEND_WEBHOOK_SECRET in .env.resend. Run `npm run secrets -- --file .env.resend --prod RESEND_WEBHOOK_SECRET`. Without this secret the endpoint returns 503. The receiver verifies the raw payload and matches the current invitation email ID. Previous reminder IDs are not tracked.

## Checks

- `npm test`, `npm run typecheck` and `npm run build` cover validation, placement, PDF stamping, sync script behavior and compilation.
- With a running local server, `npm run check` checks login, access control, PDF assets and MCP. `node --env-file=.env.production.local scripts/check.mjs` checks production without creating documents or sending email.
- `npm run test:flow` creates two development documents, tests revocation and concurrent signing, and verifies a download against its digest. It does not send email.
- `node --env-file=.env.local scripts/check-webhook.mjs` checks a development endpoint using a shared development RESEND_WEBHOOK_SECRET. The test uses a random message ID.
