# Connect an agent

Open **Connect agent** on your SignKit login page to copy a prompt or setup command for your own deployment. Replace `sign.example.com` below with the instance you trust. The CLI and the chosen client need `SIGNKIT_MCP_KEY` in their environment. Never paste the key into chat. Ask the operator for a private TXT export containing `SIGNKIT_URL` and `SIGNKIT_MCP_KEY`. Operators can [create an account](accounts.md) for each user.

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

This installs [the Skill](../skills/signkit/SKILL.md) independently of the server connection. For manual MCP configuration, see [Agent access](#agent-access). Each deployment serves `/install.md`, `/skill.md`, `/llms.txt` and `/llms-full.txt`.

## Work with local PDFs

Use `~/.local/bin/signkit` if the executable is outside your PATH. These examples assume a signature on page 2. Inspect the actual PDF before choosing the coordinates. Both upload and prepare create new drafts.

```sh
signkit doctor --json
signkit usage --json
signkit prepare ./NDA.pdf --name "Alex Example" --to alex@example.org --field 2,0.15,0.76,0.28,0.08 --json
signkit list --json
signkit status "$ID" --json
signkit download "$ID" --out ./signed.pdf --json
```

After reviewing the recipient, fields and file, use `signkit send "$ID" --version "$UPDATED" --confirm` to email an invitation. Use the draft's `_id` and `updated` values. Add `--link-only` to activate without email and return the sensitive signing link. Only expose that output to the intended party. The CLI confirmation flag expresses the caller's intent. There is no independent approval gate.

Use `signkit --help` for all commands. For a source checkout, run `node packages/cli/signkit.mjs doctor --url http://localhost:3000` with your development key. Use the deployment's `/install.md` for upgrade and removal instructions.

## Agent access

The MCP server speaks stateless Streamable HTTP. Use a trusted client with `Authorization: Bearer <SIGNKIT_MCP_KEY>`. This key grants sender access to the workspace. Keep it out of prompts, checked-in configuration and logs. For Codex, export the key in the client process and replace the example host below with your own domain.

```toml
[mcp_servers.signkit]
url = "https://sign.example.com/api/mcp"
bearer_token_env_var = "SIGNKIT_MCP_KEY"
```

- Check available storage with `get_usage`. The response shows used, reserved and quota in bytes. A null quota means unlimited storage.
- Call `create_upload`, then POST binary PDF bytes with Content-Type `application/pdf` to the returned single-use URL. Pass the returned `storageId` and a title to `create_draft`.
- Use `prepare_draft` with the document id, version (latest updated timestamp), title, name, email and fields. Each field uses a one-indexed page and displayed page fractions measured from the top left. For example, `{"page":1,"x":0.1,"y":0.7,"w":0.28,"h":0.08}`.
- Review the prepared draft with the sender. Call `request_signature` with id, version, sendEmail and confirmed. Email delivery is a real side effect. Treat the returned URL as a credential.
- Use `list_documents`, `get_document`, `signing_link`, `send_reminder`, `revoke_request` and `download_signed_pdf` as needed. Only request a signing link when sharing it with its intended recipient. Download a completed file with an authenticated POST to `/api/download` using JSON `{"id":"..."}` and the same bearer key.

[← SignKit](../README.md)
