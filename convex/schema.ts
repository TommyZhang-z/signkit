import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
export const field = v.object({
  page: v.number(),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
});
export const details = {
  title: v.string(),
  name: v.string(),
  email: v.string(),
  fields: v.array(field),
};
export default defineSchema({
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
  uploads: defineTable({
    tenant: v.string(),
    token: v.string(),
    until: v.number(),
    file: v.optional(v.id("_storage")),
    claimed: v.boolean(),
    size: v.optional(v.number()),
  })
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
    audit: v.array(v.object({ at: v.number(), event: v.string() })),
  })
    .index("updated", ["updated"])
    .index("workspace", ["tenant", "updated"])
    .index("cleanup", ["deleteAt"])
    .index("pendingExpiry", ["state", "expires"])
    .index("mail", ["mailId"])
    .index("original", ["original"]),
});
