# Connect an agent to SignKit

This guide connects a sender to {{ORIGIN}}. Recipients only need their invitation. A public copy of the source does not grant access to anyone's workspace.

## Desktop agents

Ask the operator for your private SignKit TXT. Check that its SIGNKIT_URL matches {{ORIGIN}}. Keep the file and key out of chats, shared configuration, logs and source control. The key grants sender access to the account, including real email delivery.

1. Add a remote MCP server named signkit. Choose Streamable HTTP and paste {{ORIGIN}}/api/mcp.
2. In the client's private bearer token field, enter the sk_ value from SIGNKIT_MCP_KEY. For a custom header instead, use Authorization with value Bearer followed by one space and the key.
3. Ask the agent to call get_usage only. Check your account and storage quota. No email or upload is needed.

豆包工作桌面端可在「插件 · 技能 → 添加 → 新建自定义连接器」填写上面的地址，添加自定义请求头 Authorization，值为 Bearer 加空格和自己的密钥。保存后让它“只调用 SignKit 的 get_usage 查询用量”。其他版本请先确认有自定义 MCP 和请求头设置。不要把密钥发到对话里。

Switch models within the connected client as usual. Each separate desktop app needs its own connection. Clients limited to built-in connectors or OAuth cannot use a bearer key directly. Connecting MCP does not grant filesystem access. Local PDF upload and download require binary HTTP support or a client that can run the CLI below.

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

## Optional CLI, Skill and remote MCP setup

The following setup is for Codex, Claude Code and Gemini CLI. Use Node 22.13+ with npm on macOS, Linux or WSL. Check the requested client with codex --version, claude --version or gemini --version. Use SIGNKIT_MCP_KEY in the environment for both setup and your client. If absent, ask the sender to set it privately. Never ask for an owner key or print environment values.

~~~sh
npx --yes --prefer-online {{LATEST}} setup --client codex
~~~

Substitute claude or gemini for codex, or use all for every detected CLI. The legacy both option selects Codex and Claude Code. Add --dry-run --json to inspect the plan without credentials or configuration changes. Download the package only from the trusted deployment. Verify the download against {{LATEST}}.sha256. For a pinned install use {{TARBALL}} and its matching {{TARBALL}}.sha256.

Setup verifies the MCP handshake and tool list, adds a user-level signkit connection with an environment variable reference and installs the bundled skill into the selected client's skills directory. It installs the executable at ~/.local/bin/signkit. Use its absolute path if the directory is outside PATH. Existing conflicting configurations require manual review. Run setup again after resolving a conflict.

## Verify CLI setup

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

For Gemini CLI in a POSIX shell, preserve the environment reference as well.

~~~sh
gemini mcp add --scope user --transport http --header 'Authorization: Bearer ${SIGNKIT_MCP_KEY}' signkit {{ORIGIN}}/api/mcp
~~~

The workflow is at {{ORIGIN}}/skill.md. To install the public skill alone, use npx skills add TommyZhang-z/signkit --skill signkit. Skill installation alone does not grant workspace access.

## Upgrade and remove

For upgrades use the current package from this instance's /install.md and repeat setup for the same clients. Keep existing local edits if a conflict is reported. For removal, use codex mcp remove signkit, claude mcp remove signkit --scope user or gemini mcp remove --scope user signkit for the chosen client. Review and remove only the SignKit files installed in its skills/signkit directory, the ~/.local/bin/signkit symlink and ~/.local/share/signkit directory when no longer needed. Removing a client does not revoke the workspace key.
