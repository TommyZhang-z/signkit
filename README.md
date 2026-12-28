# SignKit

SignKit is a self-hosted PDF signing workspace built with Next.js and Convex. A sender can prepare requests in the browser or through the MCP endpoint at `/api/mcp`. Recipients review a PDF on their phone or computer and draw or type a signature.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FTommyZhang-z%2Fsignkit&project-name=signkit&repository-name=signkit&env=SIGNKIT_OWNER_KEY&envDescription=Use+a+random+64-character+hex+secret.+Save+it+for+administrator+login.&envLink=https%3A%2F%2Fgithub.com%2FTommyZhang-z%2Fsignkit%2Fblob%2Fmain%2Fdocs%2Fself-host.md&products=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22convex%22%2C%22productSlug%22%3A%22convex%22%2C%22protocol%22%3A%22storage%22%7D%5D)

## Self-host in one command

```sh
git clone https://github.com/TommyZhang-z/signkit.git && cd signkit && sh scripts/self-host.sh
```

Docker Compose starts the app and a private Convex backend. Use the owner key saved in `.env.docker` at http://localhost:3000. For Vercel, click Deploy above, connect Convex and supply a random owner key generated with `openssl rand -hex 32`. Follow the authenticated setup wizard. [Deployment guide](docs/self-host.md) · [MIT license](LICENSE).

## Host other people's agents

The owner signs in on the web. In **Settings** create an isolated account, choose unlimited storage or a fixed MiB limit and send the one-time TXT export privately. Each `sk_` key grants access to one account via MCP and CLI. Keys are stored as hashes with a display suffix. There is no public registration. The owner can issue multiple keys per account, suspend the account, change its quota or revoke keys.

An operator's trusted local agent can provision an account using the CLI. This command requires a private environment containing APP_URL and SIGNKIT_OWNER_KEY. Keep owner credentials separate from agents using the signing tools. Pick a new output path outside the repository. The command never prints the key. For Docker replace `.env.signkit` with `.env.docker`.

```sh
node --env-file=.env.signkit packages/cli/signkit.mjs create-account "Example" --quota-mib 100 --out ~/signkit-example.txt --confirm
```

Use `--quota-mib unlimited` for no account cap. Check usage with `signkit usage --json` or the MCP tool `get_usage`. Usage includes staged PDFs, originals and actual signature updates in bytes. An upload becomes the original without a copy. Each pending request reserves 1 MiB for its update. The reservation is released on completion, revocation or expiration. Changing a limit never deletes a file. Exceeding the limit blocks new allocations.

## Connect an agent

Open **Connect agent** on your SignKit login page to copy a prompt or setup command for your own deployment. Replace `sign.example.com` below with the instance you trust. The CLI and the chosen client need `SIGNKIT_MCP_KEY` in their environment. Never paste the key into chat. The operator provides a separate TXT file for each new Agent key.

**Give your agent one instruction**

> Read https://sign.example.com/install.md and install SignKit for me. Verify the connection without sending anything.

**Install the CLI, Skill and MCP connection together**

```sh
npx --yes https://sign.example.com/signkit-0.3.0.tgz setup
```

Requires Node 22.13+ on macOS, Linux or WSL and either Codex CLI or Claude Code. Pass `--client codex`, `--client claude` or `--client both` for unattended setup. Add `--dry-run --json` to preview the paths and endpoint. The installer checks the connection and installs under your home directory. It uses a versioned package hosted on your own instance. Restart your client with the environment variable available.

**Install just the workflow**

```sh
npx skills add TommyZhang-z/signkit --skill signkit
```

This installs [the Skill](skills/signkit/SKILL.md) independently of the server connection. For manual MCP configuration, see [Agent access](#agent-access). Each deployment serves `/install.md`, `/skill.md`, `/llms.txt` and `/llms-full.txt`.

## Work with local PDFs

Use `~/.local/bin/signkit` if the executable is outside your PATH. These examples assume a signature on page 2. Inspect the actual PDF before choosing the coordinates. Both upload and prepare create new drafts.

```sh
signkit doctor --json
signkit prepare ./NDA.pdf --name "Alex Example" --to alex@example.org --field 2,0.15,0.76,0.28,0.08 --json
signkit list --json
signkit status "$ID" --json
signkit download "$ID" --out ./signed.pdf --json
```

After reviewing the recipient, fields and file, use `signkit send "$ID" --version "$UPDATED" --confirm` to email an invitation. Use the draft's `_id` and `updated` values. Add `--link-only` to activate without email and return the sensitive signing link. Only expose that output to the intended party. The CLI confirmation flag expresses the caller's intent. There is no independent approval gate.

Use `signkit --help` for all commands. For a source checkout, run `node packages/cli/signkit.mjs doctor --url http://localhost:3000` with your development key. Use the deployment's `/install.md` for upgrade and removal instructions.

## Using the workspace

1. Sign in with `SIGNKIT_OWNER_KEY`. Use the key for your own deployment.
2. Upload a PDF or choose **Use sample PDF**. Enter one recipient's name and email. Click a page to place each signature box and drag to reposition it.
3. Choose **Save draft**, **Send invitation** or turn off email and choose **Create signing link**. A request becomes read-only once activated. You can revoke a pending link.
4. The recipient uses a private link valid for up to 30 days, reviews the document, accepts electronic signing and applies one signature to all fields. The sender can download both files and a JSON activity log.

Anyone holding the link can sign and access the completed PDF until expiry. The name and email come from the sender. There is no independent identity verification, certificate-based PDF signature, or third-party timestamp. Use a static, unencrypted PDF. Rewriting an existing digitally signed PDF may invalidate its signatures. The audit record contains timestamps and SHA-256 hashes and is editable by database administrators.

**Retention** defaults to 30 days from creation, restarted at signing. Settings changes apply on creation or signing. Files, activity and the document record expire together. Access ends at the deadline and cleanup runs every 15 minutes. Abandoned uploads expire after 15 minutes. Existing documents from v0.2 get at least 30 more days after upgrade. External copies and independent backups are outside this policy.

New signatures use an incremental PDF update. Downloads reconstruct the original plus its update and verify SHA-256. Existing full copies remain readable. Re-export unsupported PDFs before uploading.

Current limits are one recipient per document, 20 MB, 200 pages, 40 boxes, and the latest 250 documents in the list.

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

Use Node 24, npm and the Convex and Vercel CLIs. Run `npm ci` and `npx convex dev --once`. Set APP_URL in the build environment for each hosted deployment. The build packages the CLI and guides with this public origin. Run `npm run agents` to regenerate them separately. The postinstall script copies the matching PDF.js worker and resources into an ignored public directory. Convex provisions the URL in `.env.local`. Set APP_URL to http://localhost:3000 and add independent values for each SIGNKIT_* variable in [.env.example](.env.example). Generate each with `openssl rand -hex 32`.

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

- `npm run test:cli` uses the local app to prepare, sign and retrieve a development PDF without email.

- `npm test`, `npm run typecheck` and `npm run build` cover validation, placement, PDF stamping, sync script behavior and compilation.
- With a running local server, `npm run check` checks login, access control, PDF assets and MCP. `node --env-file=.env.production.local scripts/check.mjs` checks production without creating documents or sending email.
- `npm run test:flow` creates two development documents, tests revocation and concurrent signing, and verifies a download against its digest. It does not send email.
- `node --env-file=.env.local scripts/check-webhook.mjs` checks a development endpoint using a shared development RESEND_WEBHOOK_SECRET. The test uses a random message ID.
