export const names = [
  "envelope.sent",
  "envelope.viewed",
  "recipient.signed",
  "envelope.completed",
  "envelope.revoked",
  "envelope.overdue",
] as const;
export type EventName = (typeof names)[number];
const descriptions: Record<EventName, string> = {
  "envelope.sent":
    "A draft became an active signature request, including link-only requests.",
  "envelope.viewed":
    "A signer or reviewer opened a pending envelope for the first time.",
  "recipient.signed":
    "One signer submitted a signature, including the last signer.",
  "envelope.completed": "All signers have signed the envelope.",
  "envelope.revoked": "The sender revoked an active request.",
  "envelope.overdue": "A pending envelope reached its signing deadline.",
};
const envelope_id = {
  type: "string",
  description: "SignKit envelope ID. Omit to monitor the connected workspace.",
};
export const catalog = names.map((name) => ({
  name,
  description: descriptions[name],
  delivery: ["webhook"],
  inputSchema: {
    type: "object",
    properties: { envelope_id },
    additionalProperties: false,
  },
  payloadSchema: {
    type: "object",
    properties: {
      envelope_id: { type: "string" },
      recipient_id: { type: "string" },
    },
    required: ["envelope_id"],
    additionalProperties: false,
  },
}));
