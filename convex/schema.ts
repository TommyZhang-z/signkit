import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
export const source = v.object({
  name: v.string(),
  hash: v.string(),
  pages: v.number(),
  bytes: v.number(),
  signedHash: v.optional(v.string()),
});
export const attachment = v.object({
  original: v.id("_storage"),
  originalHash: v.string(),
  pages: v.number(),
  layers: v.optional(v.array(v.id("_storage"))),
  partialHash: v.optional(v.string()),
  signedHash: v.optional(v.string()),
});
export const person = v.object({
  id: v.string(),
  name: v.string(),
  email: v.string(),
  role: v.union(
    v.literal("signer"),
    v.literal("reviewer"),
    v.literal("receiver"),
  ),
  receive: v.optional(v.boolean()),
  signedAt: v.optional(v.number()),
  viewedAt: v.optional(v.number()),
  finalViewedAt: v.optional(v.number()),
  sentAt: v.optional(v.number()),
  copyAt: v.optional(v.number()),
  lastAttempt: v.optional(v.number()),
  attempts: v.optional(v.number()),
});
export const field = v.object({
  fileIndex: v.optional(v.number()),
  pages: v.optional(v.union(v.literal("all"), v.array(v.number()))),
  recipientId: v.optional(v.string()),
  type: v.optional(
    v.union(
      v.literal("signature"),
      v.literal("name"),
      v.literal("initials"),
      v.literal("date"),
      v.literal("text"),
    ),
  ),
  label: v.optional(v.string()),
  page: v.number(),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
});
export const details = {
  participants: v.optional(v.array(person)),
  title: v.string(),
  name: v.string(),
  email: v.string(),
  fields: v.array(field),
};
export default defineSchema({
  subscriptions: defineTable({
    sid: v.string(),
    tenant: v.string(),
    parent: v.string(),
    name: v.string(),
    url: v.string(),
    secret: v.string(),
    previous: v.optional(v.string()),
    rotateUntil: v.optional(v.number()),
    verifiedAt: v.number(),
    until: v.number(),
    filter: v.optional(v.id("documents")),
  })
    .index("tenant", ["tenant"])
    .index("sid", ["sid"])
    .index("until", ["until"])
    .index("rotation", ["rotateUntil"]),
  eventOutbox: defineTable({
    subscription: v.id("subscriptions"),
    name: v.string(),
    envelope: v.id("documents"),
    recipient: v.optional(v.string()),
    at: v.number(),
    attempt: v.number(),
    next: v.number(),
  }).index("next", ["next"]),
  settings: defineTable({ days: v.number(), setup: v.boolean() }),
  accounts: defineTable({
    tenant: v.string(),
    name: v.string(),
    quota: v.union(v.null(), v.number()),
    disabled: v.boolean(),

    reserved: v.number(),
    used: v.number(),
  }).index("tenant", ["tenant"]),
  keys: defineTable({
    tenant: v.string(),
    label: v.string(),
    digest: v.string(),
    suffix: v.string(),
  })
    .index("tenant", ["tenant"])
    .index("digest", ["digest"]),
  uploadSessions: defineTable({
    tenant: v.string(),
    parent: v.string(),
    expected: v.number(),
    until: v.number(),
    purgeAt: v.number(),
    document: v.optional(v.id("documents")),
    cancelled: v.optional(v.boolean()),
  }).index("purge", ["purgeAt"]),
  uploads: defineTable({
    sessionId: v.optional(v.id("uploadSessions")),
    slot: v.optional(v.number()),
    tenant: v.string(),
    token: v.string(),
    until: v.number(),
    file: v.optional(v.id("_storage")),
    claimed: v.boolean(),

    browser: v.optional(v.boolean()),
    parent: v.optional(v.string()),
    size: v.optional(v.number()),
  })
    .index("session", ["sessionId"])
    .index("token", ["token"])
    .index("until", ["until"])
    .index("file", ["file"])
    .index("tenant", ["tenant", "until"]),
  documents: defineTable({
    tenant: v.optional(v.string()),
    deleteAt: v.optional(v.number()),
    protectedUntil: v.optional(v.number()),
    lastEmail: v.optional(v.number()),
    bytes: v.optional(v.number()),
    reserve: v.optional(v.number()),
    delta: v.optional(v.boolean()),
    ...details,
    attachments: v.optional(v.array(attachment)),
    sources: v.optional(v.array(source)),
    layers: v.optional(v.array(v.id("_storage"))),
    partialHash: v.optional(v.string()),
    autoMail: v.optional(v.boolean()),
    original: v.id("_storage"),
    signed: v.optional(v.id("_storage")),
    pages: v.number(),
    originalHash: v.string(),
    signedHash: v.optional(v.string()),
    state: v.union(
      v.literal("draft"),
      v.literal("pending"),
      v.literal("completed"),
      v.literal("void"),
      v.literal("expired"),
    ),
    updated: v.number(),
    expires: v.optional(v.number()),
    viewed: v.optional(v.number()),
    mailId: v.optional(v.string()),
    delivery: v.optional(v.string()),
    audit: v.array(
      v.object({
        at: v.number(),
        event: v.string(),
        person: v.optional(v.string()),
        role: v.optional(v.string()),
        hashes: v.optional(v.array(v.string())),
        hash: v.optional(v.string()),
      }),
    ),
  })
    .index("updated", ["updated"])
    .index("workspace", ["tenant", "updated"])
    .index("cleanup", ["deleteAt"])
    .index("pendingExpiry", ["state", "expires"])
    .index("mail", ["mailId"])
    .index("original", ["original"]),
});
