# Release notes

### 0.8.0

- **Added** ChatGPT attachment picker, draft placement editor, local desktop PDF import and six MCP Events for Dot.
- **Changed** Attachment failures return an error. Browser links require an explicit request.

### 2026-12-28

- **Added** Agents can request an image of a specific PDF page to locate signature lines, including rotated pages.
- **Improved** When chat attachments are inaccessible, use a private browser link. Tell the agent when the upload finishes and it can find the exact draft. Unfinished uploads can be cancelled.
- **Fixed** Connection diagnostics now distinguish MCP access, upload endpoint reachability and network errors without sending a PDF.
- **Added** Send up to five separate PDFs in one envelope. Assign signatures, initials, names, dates and text to parallel signers. Reviewers can read without approving. Receivers get the final files.
- **Added** Navigate fields in page order, repeat values across pages and see when completed files expire. Download individual PDFs or a ZIP, with an optional audit report.
- **Added** Import attachments from compatible chat clients or use a private browser upload link. The CLI accepts multiple files and can download a selected PDF or the audit log.

- **Added** Install without a key and run `signkit login` privately before first use. The CLI and desktop MCP connection share the saved login. Desktop agents can connect through a local stdio command using a private account TXT. Setup now includes Gemini CLI.
- **Improved** Connect agent opens with a prompt to install the CLI, Skill and MCP connection. The MCP tab offers a remote endpoint and copyable stdio JSON for an API key or a private TXT file.
- **Fixed** The 0.3.0 installer URL works again. New setup commands use a stable download link.
