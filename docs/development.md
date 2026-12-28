# Develop SignKit locally

Use Node 24 and npm. From the repository root, run

```sh
npm ci
npx convex dev --once
```

Convex provisions the URL in `.env.local`. Set `APP_URL` to http://localhost:3000 and add independent values for each `SIGNKIT_*` variable in [.env.example](../.env.example). Generate each with `openssl rand -hex 32`.

```sh
npm run secrets -- --file .env.local SIGNKIT_SERVICE_KEY APP_URL
npm run dev
```

Set `APP_URL` in the build environment for each hosted deployment. The build packages the CLI and guides with this public origin. Run `npm run agents` to regenerate them separately. The postinstall script copies the matching PDF.js worker and resources into an ignored public directory.

Keep credentials, signed PDFs, audit exports and signing links out of version control and public issue reports. Use synthetic documents for testing.

## Preserve existing installer links

Before bumping the CLI version, archive the source of the outgoing release. From a clean checkout of its release commit, run

```sh
version=$(node -p "require('./packages/cli/package.json').version")
git archive --format=tar.gz --output="packages/releases/$version.tar.gz" HEAD LICENSE packages/cli/package.json packages/cli/credentials.mjs packages/cli/setup.mjs packages/cli/signkit.mjs skills/signkit/SKILL.md skills/signkit/agents/openai.yaml
```

Commit the source archive with the version bump and add the version to the installer test. The build recreates historical installers for each deployment, including its own origin and checksums. The 0.3.0 archive comes from commit `54c2d1d`. The 0.4.0 archive comes from `1df52f0`. Never archive credentials or an instance-specific package.

## Checks

- `npm run test:envelope` checks native attachment metadata, browser upload, concurrent signing, PDF rendering operations, ZIP, audit and role permissions using synthetic data in development.
- `npm run test:cli` uses the local app to prepare, sign and retrieve a development PDF without email.
- `npm test`, `npm run typecheck` and `npm run build` cover validation, placement, PDF stamping, sync script behavior and compilation.
- With a running local server, `npm run check` checks login, access control, PDF assets and MCP. `node --env-file=.env.production.local scripts/check.mjs` checks production without creating documents or sending email.
- `npm run test:flow` creates two development documents, tests revocation and concurrent signing, and verifies a download against its digest. It does not send email.
- `node --env-file=.env.local scripts/check-webhook.mjs` checks a development endpoint using a shared development RESEND_WEBHOOK_SECRET. The test uses a random message ID.
- On a disposable local Docker instance only, `node --env-file=.env.docker scripts/test-isolation.mjs` creates test accounts and files to check isolation, quotas and signing.

For production, see [deployment](self-host.md) and [syncing secrets](self-host.md#sync-secrets-to-convex).

[← SignKit](../README.md)
