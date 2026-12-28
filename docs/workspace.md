# Send and sign a PDF

1. Sign in with `SIGNKIT_OWNER_KEY`. Use the key for your own deployment.
2. Upload a PDF or choose **Use sample PDF**. Enter one recipient's name and email. Click a page to place each signature box and drag to reposition it.
3. Choose **Save draft**, **Send invitation** or turn off email and choose **Create signing link**. A request becomes read-only once activated. You can revoke a pending link.
4. The recipient uses a private link valid for up to 30 days, reviews the document, accepts electronic signing and applies one signature to all fields. The sender can download both files and a JSON activity log.

## Who can sign?

Anyone holding the link can sign and access the completed PDF until expiry. The name and email come from the sender. There is no independent identity verification, certificate-based PDF signature, or third-party timestamp. Use a static, unencrypted PDF. Rewriting an existing digitally signed PDF may invalidate its signatures. The audit record contains timestamps and SHA-256 hashes and is editable by database administrators.

## Retention and storage

Retention defaults to 30 days from creation, restarted at signing. Settings changes apply on creation or signing. Files, activity and the document record expire together. Access ends at the deadline and cleanup runs every 15 minutes. Abandoned uploads expire after 15 minutes. Existing documents from v0.2 get at least 30 more days after upgrade. External copies and independent backups are outside this policy.

New signatures use an incremental PDF update. Downloads reconstruct the original plus its update and verify SHA-256. Existing full copies remain readable. See [storage quotas](accounts.md#storage-quotas) for details. Re-export unsupported PDFs before uploading.

## Limits

Current limits are one recipient per document, 20 MB, 200 pages, 40 boxes, and the latest 250 documents in the list.

[← SignKit](../README.md)
