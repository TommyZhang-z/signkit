# Deploy your own SignKit

Use a dedicated Convex project or Docker volume for every instance. The browser administrator and Agent accounts have different credentials. The server operator controls the underlying database and files. This is application-level isolation.

## Vercel and Convex Cloud

1. Generate a private owner key using a password manager or `openssl rand -hex 32`. Save it before starting. Click **Deploy** in the [README](../README.md).
2. Authorize the repository and add the Convex integration. Enter the random value for `SIGNKIT_OWNER_KEY`. The production build uses the integration's `CONVEX_DEPLOY_KEY` to deploy Convex, build the app and synchronize the service key and origin. This requires Vercel system environment variables. Use the project's stable production domain. For a custom domain set `APP_URL` to its HTTPS origin without a trailing slash and redeploy.
3. Open the production origin, sign in using the owner key and follow setup. Check the displayed domain, optionally export an Agent key for **your own** files, and choose the retention period.
4. Try **Use sample PDF**, disable email, create a signing link and test it in a private window. Download both copies before they expire.

For an existing Convex project use its production deploy key in Vercel Production only, or follow the manual deployment section of the README. Avoid connecting preview builds to production data. In the one-secret template the signing, service and default MCP keys derive from the random owner key. Rotating it changes those derived keys and invalidates old links. The manual configuration supports independent keys. Never reuse credentials between instances.

See [Convex deployment on Vercel](https://docs.convex.dev/production/hosting/vercel) and [Vercel Deploy Button](https://vercel.com/docs/deploy-button/environment-variables).

## Docker Compose

Install Docker with Compose v2, Git and OpenSSL. On a fresh machine run

```sh
git clone https://github.com/TommyZhang-z/signkit.git && cd signkit && sh scripts/self-host.sh
```

The script creates a private `.env.docker`, starts the Convex backend with a persistent volume, deploys functions and starts Next.js at http://localhost:3000. The backend and its admin credential stay off the public network. No Vercel or Convex Cloud login is required. Sign in with `SIGNKIT_OWNER_KEY` from the file. Save this file and back up the data volume securely.

For a public deployment, set the origin on the first run and terminate HTTPS with a reverse proxy. Forward traffic to the loopback port. Allow at least 21 MiB request bodies. Example for a fresh checkout

```sh
APP_URL=https://sign.example.com SIGNKIT_PORT=3000 sh scripts/self-host.sh
```

For upgrades, back up first, update the checkout and rerun the script. Edit the existing `.env.docker` to change the origin or port before rerunning. Use `docker compose --env-file .env.docker down` to stop the instance. Removing the volume destroys the database and files. The bundled Docker configuration keeps Convex HTTP actions private, including inbound webhooks. See [Convex self-hosting](https://github.com/convex/convex-backend/blob/main/self-hosted/README.md).

## Email and accounts

Link-only signing works immediately. To send email, configure `RESEND_API_KEY` and `RESEND_FROM` in Convex for a verified sending domain. For Docker, use the self-hosted Convex CLI or dashboard on a private connection. Delivery events require a separate webhook subscription. All accounts share the operator's sending identity. Give keys to people you trust to send invitations from it.

Use **Settings → New agent account** for each external user. Send the downloaded TXT privately. The file contains an origin and a secret and can be read as a dotenv file. Avoid sharing the administrator's key or a key for the administrator's documents. Use **Manage** to suspend access, adjust the account limit, add a key or revoke a compromised one. Revoking sender credentials does not invalidate signing links already issued to recipients.
