# Connect an agent to SignKit

This guide connects a sender to {{ORIGIN}}. Recipients only need their invitation. A public copy of the source does not grant access to anyone's workspace.

## Check the destination and credentials

Use this instance only if it belongs to the sender or they explicitly trust it. For another deployment, use its own /install.md. Do not forward a key to another origin. Never display credentials, paste them into chat or put their values in commands, shell history or client configuration.

The sender must provide SIGNKIT_MCP_KEY in the environment of both the CLI and the client. It grants sender access, including access to document data. It differs from the browser owner key. If absent, ask the sender to set it privately in their environment or secret manager and restart the client. Browser login does not provision it.

If the operator supplied a private TXT export, it contains SIGNKIT_URL and SIGNKIT_MCP_KEY. Verify its origin privately before using it. Use a local dotenv reader or secret manager. Never source an untrusted file in the shell. Use signkit usage --json to see storage, reservations, quota in bytes and retention. Never ask for the owner key.

## Install

Use Node 22.13+ with npm on macOS, Linux or WSL. Detect the intended client with codex --version or claude --version. If both are installed and the choice is unclear, ask which to connect.

~~~sh
npx --yes {{TARBALL}} setup --client codex
~~~

Substitute claude or both for codex as requested. Add --dry-run --json to inspect the plan without credentials or configuration changes. Download the package only from the trusted deployment. Its SHA-256 digest is at {{TARBALL}}.sha256.

Setup verifies the MCP handshake and tool list, adds a user-level signkit connection with an environment variable reference and installs the bundled skill into the selected client's skills directory. It installs the executable at ~/.local/bin/signkit. Use its absolute path if the directory is outside PATH. Existing conflicting configurations require manual review. Run setup again after resolving a conflict.

## Verify

~~~sh
~/.local/bin/signkit doctor --json
~~~

Check for connected true and the expected origin. Restart the selected client with SIGNKIT_MCP_KEY available. Check that signkit is enabled using the client's MCP settings. Do not dump resolved headers into chat. No PDF upload, signing link, test email or write operation is required. Report which parts are ready and which still need credentials or a restart.

## Manual connections

Codex can register just the remote server with the following command.

~~~sh
codex mcp add signkit --url {{ORIGIN}}/api/mcp --bearer-token-env-var SIGNKIT_MCP_KEY
~~~

Claude Code supports this command in a POSIX shell. Keep the single quotes to preserve the environment reference.

~~~sh
claude mcp add --scope user --transport http signkit {{ORIGIN}}/api/mcp --header 'Authorization: Bearer ${SIGNKIT_MCP_KEY}'
~~~

For other clients, use Streamable HTTP at {{ORIGIN}}/api/mcp and configure a bearer token in the client's secure credential settings. The workflow is at {{ORIGIN}}/skill.md. To install the public skill alone, use npx skills add TommyZhang-z/signkit --skill signkit. Skill installation alone does not grant workspace access.

## Upgrade and remove

For upgrades use the current package from this instance's /install.md and repeat setup for the same clients. Keep existing local edits if a conflict is reported. For removal, use codex mcp remove signkit or claude mcp remove signkit --scope user for the chosen client. Review and remove only the SignKit files installed in its skills/signkit directory, the ~/.local/bin/signkit symlink and ~/.local/share/signkit directory when no longer needed. Removing a client does not revoke the workspace key.
