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
  documents: defineTable({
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
    ),
    updated: v.number(),
    expires: v.optional(v.number()),
    viewed: v.optional(v.number()),
    mailId: v.optional(v.string()),
    delivery: v.optional(v.string()),
    audit: v.array(v.object({ at: v.number(), event: v.string() })),
  })
    .index("updated", ["updated"])
    .index("mail", ["mailId"])
    .index("original", ["original"]),
});
