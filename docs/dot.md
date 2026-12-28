# Dot event integration proposal

**Design only.** SignKit currently exposes MCP tools over HTTPS. No Dot subscription, background monitoring or webhook delivery to OpenAI is active. The existing Resend webhook is unrelated.

## Proposed first release

Register the remote MCP service with the intended ChatGPT workspace and verify plugin authentication, event eligibility and user approval in a test workspace. A local CLI login does not authorize a cloud subscription. Follow the [OpenAI MCP Events guide](https://developers.openai.com/plugins/build/mcp-events) and verify the live protocol before shipping.

Advertise `capabilities.events` only when the methods are available. Start with `envelope.viewed`, `recipient.signed`, `envelope.completed`, `envelope.revoked` and `envelope.expired`. Distinguish email acceptance from actual delivery. Leave decline and reminder events out until those states exist.

- `events/list` describes each event's input filter schema, payload schema and webhook delivery mode. Default to this authenticated account. Allow narrowing by envelope ID.
- `events/subscribe` validates the caller, name, arguments, TTL, cursor and webhook delivery parameters. Derive an opaque stable ID from the principal, event, canonical filter and callback URL. Validate the supplied webhook secret, encrypt it in storage and verify the callback with a short-lived signed, single-use challenge before activation. Require a successful echo. Enforce HTTPS, public addresses pinned at connection time, no redirects and bounded requests. Return the ID, refresh deadline and cursor state. Renew the same subscription idempotently and handle secret rotation.
- `events/unsubscribe` authenticates the same principal and removes the matching subscription idempotently. Expiration, account suspension and key revocation stop queued deliveries too.

## Convex delivery

Write a minimal outbox record in the mutation that changes the envelope. Use a stable event ID, event name, UTC timestamp, envelope ID, status and an opaque participant identifier only when necessary. Keep signing URLs, PDF content, email addresses, signatures, secrets and filenames out of the payload and logs.

A scheduled action rechecks workspace scope and subscription validity, signs the exact body using Standard Webhooks and includes the MCP subscription ID. Use a stable webhook ID, fresh timestamp and signature on retry. Deduplicate per subscription and event. Bound exponential backoff with jitter, honor rate limits and stop on permanent failures or deletion. Clean up outbox rows with the envelope.

Test challenge failure, renewal, duplicate callbacks, forged or cross-workspace subscription requests, temporary failure, key revocation, expired files and concurrent final signatures. One completion event should be emitted per envelope. Uploading signed files to Drive would require separate authorization.
