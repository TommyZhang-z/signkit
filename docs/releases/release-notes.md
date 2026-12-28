# Release notes

### 2026-12-28

- **Added** Install without a key and run `signkit login` privately before first use. The CLI and desktop MCP connection share the saved login. Desktop agents can connect through a local stdio command using a private account TXT. Setup now includes Gemini CLI.
- **Improved** Connect agent opens with a prompt to install the CLI, Skill and MCP connection. The MCP tab offers a remote endpoint and copyable stdio JSON for an API key or a private TXT file.
- **Fixed** The 0.3.0 installer URL works again. New setup commands use a stable download link.
