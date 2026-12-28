# ChatGPT and Dot

The private plugin in [packages/signkit](../packages/signkit) uses the remote MCP server. It contains no keys. For a different deployment, update the endpoint and homepage before packaging. Zip the single `signkit` directory. Configure the workspace bearer key privately in the host's connection settings.

## In-chat workflow

1. In a chat with the plugin enabled, call `get_usage` to check the connection.
2. Attach a non-sensitive test PDF and ask SignKit to create a private draft and preview page 1 without sending. The host needs to pass `file_id` and `download_url` through [file parameters](https://developers.openai.com/plugins/reference). Local paths do not grant the remote server access. The tool accepts up to five PDFs and 20 MiB combined.
3. If the host does not hand off attachments, ask to open the SignKit picker. `show_signkit` without arguments offers the host library where available, or device selection through the host file API. An unsupported client can still use the desktop bridge. Browser transfer links require a separate explicit request.
4. Use `get_document_preview` to inspect original pages as JPEG images. Open `show_signkit` with `id`, `fileIndex` (zero-based) and `page` (one-based) to review fields. Drag a field to move it or drag its corner to resize. Changes to a repeated field affect every linked page. Saving checks the draft version and preserves recipients. Reopen the draft if a concurrent edit wins. Sending is a separate confirmed action.

Attachment downloads accept HTTPS on openai.com, chatgpt.com and oaiusercontent.com and their subdomains. Redirects, credentials and non-public destinations are rejected. Reselect expired files. Avoid logging temporary URLs.

## Dot subscriptions

After installing or rescanning the plugin, use a cloud chat or Dot with [MCP Events](https://developers.openai.com/plugins/build/mcp-events) enabled. For example, ask “Notify me when all signers complete this envelope. Do not send or forward any files.” The host manages subscriptions and renewals. Installing the plugin does not start a monitor.

The server advertises `events/list`, `events/subscribe` and `events/unsubscribe` over Streamable HTTP. Filter by `envelope_id` or omit it for the workspace. Payloads contain envelope ID and, where applicable, recipient ID. Retrieve current details with `get_document` before acting. No signing URLs, email addresses or PDF contents are included.

| Event | Meaning |
| --- | --- |
| envelope.sent | Activated, including link-only delivery |
| envelope.viewed | First opening by a signer or reviewer |
| recipient.signed | One signer submitted a signature |
| envelope.completed | All signers finished |
| envelope.revoked | Sender revoked the request |
| envelope.overdue | Pending request expired, detected during the 15-minute cleanup cycle |

Only HTTPS callbacks on openai.com or chatgpt.com and their subdomains are allowed. Each destination is checked and pinned to a public address on every connection. Verification uses a signed challenge with a five-minute cache per principal and URL. Subscriptions expire after one day by default, at most seven days per renewal, with up to 20 per tenant. Rotated webhook secrets overlap for five minutes. Convex stores subscription secrets privately and schedules delivery from an outbox in the same transaction as the change. Transient failures get up to five retries. HTTP 410 removes the subscription and 413 ends that delivery. Deduplicate by event ID. There is no replay. Revoked agent keys and disabled workspaces fail the delivery check.

For manual deployments set `SIGNKIT_OWNER_DIGEST` on Convex to the lowercase SHA-256 hex digest of the effective owner MCP key and update it when rotating that key. The integration build and Docker setup do this with `scripts/sync-backend.mjs`. Without a matching digest owner-key delivery is disabled. Agent account keys are checked directly against their stored digests.

## Testing

Run `npm run test:chat` against a configured development deployment. It substitutes DNS and HTTPS fixtures for the attachment host and challenge callback, then exercises the MCP route, real Convex draft, JPEG rendering, stale-edit rejection and subscription lifecycle. With the development server running, `npm run test:desktop` checks local directory restrictions and the real stdio-to-HTTP upload. Both scripts remove their own drafts. For end-to-end host testing, confirm a real attachment creates a draft, the editor can save, and a Dot receives a matching event and stops after unsubscribe.
