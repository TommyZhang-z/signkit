# Manage agent accounts

Sign in as the owner. Under **Settings → New agent account**, create an isolated account, choose unlimited storage or a fixed MiB limit and send the one-time TXT export privately. Each `sk_` key grants access to one account via MCP and CLI.

The TXT file contains an origin and a secret and can be read as a dotenv file. Avoid sharing the administrator's key or a key for the administrator's documents.

Use **Manage** to suspend access, adjust the account limit, add a key or revoke a compromised one. Revoking sender credentials does not invalidate signing links already issued to recipients.

Keys are stored as hashes with a display suffix. There is no public registration. You can issue multiple keys per account. They share one storage limit.

## Create an account from the CLI

An operator's trusted local agent can provision an account using the CLI. This command requires a private environment containing `APP_URL` and `SIGNKIT_OWNER_KEY`. Keep owner credentials separate from agents using the signing tools. Pick a new output path outside the repository. The command never prints the key. For Docker, replace `.env.signkit` with `.env.docker`.

```sh
node --env-file=.env.signkit packages/cli/signkit.mjs create-account "Example" --quota-mib 100 --out ~/signkit-example.txt --confirm
```

Use `--quota-mib unlimited` for no account cap.

## Storage quotas

Check usage with `signkit usage --json` or the MCP tool `get_usage`. Usage includes staged PDFs, originals and actual signature updates in bytes. An upload becomes the original without a copy.

Each pending signer reserves 1 MiB for incremental updates across the envelope. Their reservation is replaced with actual usage when they sign. Revocation and expiration release outstanding reservations. Changing a limit never deletes a file. Exceeding the limit blocks new allocations.

See the [signing guide](workspace.md#retention-and-storage) for deletion deadlines and the [agent guide](agents.md) for client setup.

[← SignKit](../README.md)
