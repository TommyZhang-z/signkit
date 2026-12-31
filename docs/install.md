# Connect an agent to SignKit

This guide connects a sender to {{ORIGIN}}. Recipients only need their invitation. A public copy of the source does not grant access to anyone's workspace.

## Chat attachments

Check whether this conversation has SignKit MCP tools. If available, use get_usage. For chat files, never run the CLI or ask for a local file path. Use create_draft_from_files with native file handles. Report missing references or import errors and stop. Only use create_upload_session when the user requests a browser link. Keep the sessionId and check get_upload_status after the sender returns. Inspect signature positions with get_document_preview. If no tools are available, connect a supported MCP client first. Installing a local CLI cannot grant a chat access to its file library.

## Install first, sign in later

Install the CLI, Skill and MCP server without an API key. Never ask the user to export a variable, paste a key into chat or share a private TXT file. Never read credentials into the conversation. Use the sender's trusted deployment.

For Codex, Claude Code or Gemini CLI on macOS, Linux or WSL, use Node.js 22.13+ and npm. Choose the current client unless the user asks for another. Run the installer in the user's desktop environment where its CLI and home directory are available.

~~~sh
npx --yes --prefer-online {{LATEST}} setup --client codex --json
~~~

Substitute claude or gemini for codex, or use all for every detected CLI. The legacy both option selects Codex and Claude Code. Add --dry-run to preview the paths. The archive checksum is at {{LATEST}}.sha256. For pinned installs use {{TARBALL}} and {{TARBALL}}.sha256.

The installer registers a local stdio bridge to {{ORIGIN}}/api/mcp and installs the Skill and CLI. Check for installed true and the expected endpoint. Restart the client to load new registrations. Existing custom registrations are left for manual review.

**For agents** — An installed result with auth set to login_required is a successful installation. Stop there. Report that setup succeeded and give the user the login command below. Do not run login on their behalf, ask for a key or try workspace tools during setup. If installed is true with auth unverified, explain that the connection still needs checking. Never expose client configuration containing credentials.

## Before the first workspace action

Run this yourself in a private terminal. Verify the displayed server and paste your SignKit agent key at the hidden prompt.

~~~sh
~/.local/bin/signkit login
~~~

Alternatively import the private TXT exported from Settings for this instance.

~~~sh
~/.local/bin/signkit login --credentials /absolute/path/to/signkit.txt
~~~

Login verifies access before saving the key in an owner-only file under ~/.config/signkit, scoped to this server. The CLI and installed MCP bridge use it automatically. The file is plain text with mode 0600. Remove it with signkit logout on shared machines. No shell profile edits or exports are needed. An explicit SIGNKIT_MCP_KEY in the client environment still takes precedence. A manually configured remote HTTP server needs its own bearer token.

Use ~/.local/bin/signkit doctor --json to check MCP connectivity, authenticated access and the upload endpoint preflight. An OPTIONS check transfers no PDF. A working terminal does not verify a separate chat sandbox. A key is required for every tool call, including get_usage. Tool discovery alone does not verify account access. Use ~/.local/bin/signkit logout to remove the saved key locally. Revoking the key in SignKit Settings disconnects all clients using it.

## Manual desktop connections

Ask the operator for your private SignKit TXT. Check that its SIGNKIT_URL matches {{ORIGIN}}. Keep the file and key out of chats, shared configuration, logs and source control. The key grants sender access to the account, including real email delivery.

1. Add a remote MCP server named signkit. Choose Streamable HTTP and paste {{ORIGIN}}/api/mcp.
2. In the client's private bearer token field, enter the sk_ value from SIGNKIT_MCP_KEY. For a custom header instead, use Authorization with value Bearer followed by one space and the key.
3. Ask the agent to call get_usage only. Check your account and storage quota. No email or upload is needed.

豆包工作桌面端可在「插件 · 技能 → 添加 → 新建自定义连接器」填写上面的地址，添加自定义请求头 Authorization，值为 Bearer 加空格和自己的密钥。保存后让它“只调用 SignKit 的 get_usage 查询用量”。其他版本请先确认有自定义 MCP 和请求头设置。不要把密钥发到对话里。

Switch models within the connected client as usual. Each separate desktop app needs its own connection. Clients limited to built-in connectors or OAuth cannot use a bearer key directly. Connecting MCP does not grant filesystem access. Use create_draft_from_files for chat attachments when your client supplies file handles. Use show_signkit only to review an existing draft by ID. For local PDFs the installed bridge can offer import_local_pdf using the Mac picker or an operator-configured SIGNKIT_IMPORT_DIR.

## Desktop clients with local MCP commands (stdio)

If the client can launch local servers but lacks a custom HTTP header, use this JSON in its MCP settings. Replace the last argument with the absolute path to your private TXT. Requires Node 22.13+ and npm. Only run the package from a trusted instance. The command forwards MCP to this instance over HTTPS. It checks the TXT destination before connecting and does not expose local files as tools.

```json
{
  "mcpServers": {
    "signkit": {
      "command": "npx",
      "args": ["--yes", "{{TARBALL}}", "mcp", "--credentials", "/absolute/path/to/signkit.txt"]
    }
  }
}
```

If the client already inherits SIGNKIT_MCP_KEY, omit the last two arguments. Choose a single connection method to avoid duplicate tools.

## Optional direct HTTP registrations with an existing environment key

Codex can register just the remote server with the following command.

~~~sh
codex mcp add signkit --url {{ORIGIN}}/api/mcp --bearer-token-env-var SIGNKIT_MCP_KEY
~~~

Claude Code supports this command in a POSIX shell. Keep the single quotes to preserve the environment reference.

~~~sh
claude mcp add --scope user --transport http signkit {{ORIGIN}}/api/mcp --header 'Authorization: Bearer ${SIGNKIT_MCP_KEY}'
~~~

For Gemini CLI in a POSIX shell, preserve the environment reference as well.

~~~sh
gemini mcp add --scope user --transport http --header 'Authorization: Bearer ${SIGNKIT_MCP_KEY}' signkit {{ORIGIN}}/api/mcp
~~~

The workflow is at {{ORIGIN}}/skill.md. To install the public skill alone, use npx skills add TommyZhang-z/signkit --skill signkit. Skill installation alone does not grant workspace access.

## Upgrade and remove

Before removing the CLI, use ~/.local/bin/signkit logout if you saved a login. For upgrades use the current package from this instance's /install.md and repeat setup for the same clients. Keep existing local edits if a conflict is reported. For removal, use codex mcp remove signkit, claude mcp remove signkit --scope user or gemini mcp remove --scope user signkit for the chosen client. Review and remove only the SignKit files installed in its skills/signkit directory, the ~/.local/bin/signkit symlink and ~/.local/share/signkit directory when no longer needed. Removing a client does not revoke the workspace key.
