# Send and sign an envelope

1. Sign in with your deployment's `SIGNKIT_OWNER_KEY`. Select **New envelope**, choose up to five PDFs, review their order and click **Create envelope**. Each file keeps its own pages and filename. Everyone who signs or reviews sees all originals. Use separate envelopes for different audiences.
2. Add participants with distinct email addresses. Signers can sign in any order. A reviewer reads originals without approving anything. Check **Receive completed files** for each reviewer who should also receive a copy. A receiver gets access only after signing is complete.
3. Choose a signer and a field type. Click a page to place a required field. Drag to move it. Repeating a field copies one value to the same location on every page or a chosen list of pages within that PDF. Include a signature or initials for each signer.
4. Save a draft or activate it. **Send invitations** emails signers and reviewers, then emails final links to signers, receivers and opted-in reviewers when everyone has signed. With **Create private links**, share each personal link yourself. Reopen the completed envelope to copy receiver links. Revoking a pending envelope closes all links.
5. Signers can jump between fields in PDF order, then by page, top to bottom and left to right. Each signer submits once for the entire envelope. Early finishers can reopen their link later.
6. Open the completion summary to see the deletion date. Download a single PDF, select several for a ZIP, add an audit report or download the report alone. Reviewers without copy access see only the summary. The sender can also retrieve originals and export the detailed JSON activity log.

## Access and audit

A private link grants access as its designated participant. Keep it confidential. The sender supplies names and addresses. SignKit does not independently verify identity or provide a certificate-based PDF signature or third-party timestamp. Use static, unencrypted PDFs. Updating an already digitally signed PDF may invalidate its signatures.

The audit log records timestamps, participants, field assignments, first opens, consent, signing method, mail acceptance where available and SHA-256 hashes of originals and signed revisions. The participant report omits email addresses. Database administrators can edit records. An accepted email does not prove delivery.

## Retention and storage

Retention defaults to 30 days from creation and restarts when the last signer submits. Settings changes apply at creation and completion. Links stop working at the deadline. Cleanup runs every 15 minutes and deletes originals, updates, activity and the document record. Unused uploads expire after 15 minutes. Pre-retention records receive at least 30 days of grace. External copies and independent backups are outside this policy.

SignKit stores each original once with incremental updates. Downloads reconstruct each PDF and verify its SHA-256. ZIPs and reports are generated on demand. Existing full copies remain readable. See [storage quotas](accounts.md#storage-quotas). Re-export unsupported PDFs before uploading.

## Limits

One envelope supports 1–5 PDFs, 20 MiB combined, 200 pages per PDF, 20 participants, 200 field definitions and 1,200 expanded positions. Each signer can add up to 1 MiB of updates across all files. The workspace lists the latest 250 envelopes.

[← SignKit](../README.md)
