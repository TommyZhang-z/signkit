<p align="center">
  <img src="app/icon.svg" width="80" height="80" alt="SignKit logo">
</p>

<h1 align="center">SignKit</h1>

<p align="center">
  <strong>Self-hosted PDF signing for people and AI agents.</strong><br>
  Prepare a PDF in your browser or via MCP. Recipients sign on a phone or computer without an account.
</p>

<p align="center">
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FTommyZhang-z%2Fsignkit&amp;project-name=signkit&amp;repository-name=signkit&amp;env=SIGNKIT_OWNER_KEY&amp;envDescription=Use+a+random+64-character+hex+secret.+Save+it+for+administrator+login.&amp;envLink=https%3A%2F%2Fgithub.com%2FTommyZhang-z%2Fsignkit%2Fblob%2Fmain%2Fdocs%2Fself-host.md&amp;products=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22convex%22%2C%22productSlug%22%3A%22convex%22%2C%22protocol%22%3A%22storage%22%7D%5D"><img src="https://vercel.com/button" alt="Deploy with Vercel"></a>
</p>

<p align="center">
  <a href="docs/self-host.md#docker-compose">Run with Docker</a> ·
  <a href="docs/agents.md">Connect an agent</a> ·
  <a href="docs/workspace.md">Signing guide</a> ·
  <a href="LICENSE">MIT license</a>
</p>

## Why SignKit?

I kept a VPS running just to send the occasional contract through DocuSeal. I built SignKit so I could retire that server and ask my agent to prepare PDFs and track signatures.

## Send your first PDF

After [setup](docs/self-host.md), sign in with your owner key.

1. **Upload a PDF** or choose **Use sample PDF**. Enter the recipient’s details and click where they should sign.
2. **Send** an email invitation or copy a private signing link.
3. **Download** the signed PDF and activity log. Files expire 30 days after signing by default.

## Use your agent

Choose **Connect agent** and add the MCP URL and your private bearer token to your desktop agent. With local PDF access, try this prompt.

> Prepare NDA.pdf for Alex at alex@example.org. Place a signature box on the last page. Wait for my approval before sending.

## Built with

Next.js and TypeScript power the app. Convex stores files and runs background jobs. Resend handles optional email invitations.

[Accounts and quotas](docs/accounts.md) · [CLI and MCP](docs/agents.md#work-with-local-pdfs) · [Development](docs/development.md) · [Deployment](docs/self-host.md)

## Latest updates

### 2026-12-28

- **Added** Desktop agents can connect through a local stdio command using a private account TXT. Setup now includes Gemini CLI.
- **Improved** Connect agent shows the remote MCP endpoint first.

[Release notes](docs/releases/release-notes.md)
