import { z } from "zod";
import { kinds, roles, pagesOf } from "./parties";
import { Problem } from "./pdf";
const clean = z
  .string()
  .trim()
  .max(160)
  .regex(/^[^\r\n\x00-\x1f]*$/);
export const titleSchema = clean.min(1);
const partyId = z.string().regex(/^[A-Za-z0-9_-]{1,48}$/);
const page = z.number().int().min(1).max(200);
const box = z
  .object({
    fileIndex: z
      .number()
      .int()
      .min(0)
      .max(4)
      .optional()
      .describe("Zero-based PDF index, default 0."),
    page: page.optional(),
    pages: z
      .union([z.literal("all"), z.array(page).min(1).max(200)])
      .optional()
      .describe(
        "Repeat one value at these page positions. Omit page when using pages.",
      ),
    recipientId: partyId
      .optional()
      .describe("The signer id. Required with multiple signers."),
    type: z.enum(kinds).optional().describe("Defaults to signature."),
    label: clean.max(60).optional(),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().min(0.05).max(1),
    h: z.number().min(0.015).max(1),
  })
  .refine(
    (f) =>
      !!(f.page || f.pages) && f.x + f.w <= 1.00001 && f.y + f.h <= 1.00001,
  );
export const fieldsSchema = z.array(box).max(200);
const person = z.object({
  id: partyId,
  name: clean,
  email: clean,
  role: z.enum(roles),
  receive: z
    .boolean()
    .optional()
    .describe("Reviewers only. Set true to receive a completed copy."),
});
export const detailsSchema = z.object({
  title: titleSchema,
  name: clean.default(""),
  email: clean.default(""),
  fields: fieldsSchema,
  participants: z.array(person).min(1).max(20).optional(),
});
export const recipientSchema = detailsSchema.extend({
  name: clean.min(1),
  email: z.email().max(160),
  fields: fieldsSchema.min(1),
});
export function normalize(
  input: unknown,
  counts: number[],
  requireComplete: boolean,
) {
  const data = detailsSchema.parse(input);
  const people = data.participants;
  const signers = people?.filter((p) => p.role === "signer") ?? [];
  if (people) {
    if (
      !signers.length ||
      new Set(people.map((p) => p.id)).size !== people.length
    )
      throw new Problem("Include a signer and give everyone a unique ID.");
    if (requireComplete) {
      if (people.some((p) => !p.name || !z.email().safeParse(p.email).success))
        throw new Problem("Enter a valid name and email for each participant.");
      if (
        new Set(people.map((p) => p.email.toLowerCase())).size !== people.length
      )
        throw new Problem("Use a different email for each participant.");
    }
    data.name = signers[0].name;
    data.email = signers[0].email;
  } else if (requireComplete) recipientSchema.parse(input);
  const fields = data.fields.map((f) => {
    const item = {
      ...f,
      page: f.pages === "all" ? 1 : (f.pages?.[0] ?? f.page!),
    };
    const total = counts[f.fileIndex ?? 0];
    if (!total) throw new Problem("Choose an existing PDF.");
    const pages = pagesOf(item, total);
    if (pages.some((n) => n > total) || new Set(pages).size !== pages.length)
      throw new Problem(
        "Check field page numbers. Each page must exist and appear once.",
      );
    if (people) {
      if (!item.recipientId && signers.length === 1)
        item.recipientId = signers[0].id;
      if (!signers.some((p) => p.id === item.recipientId))
        throw new Problem("Assign each field to a signer.");
    } else if (item.recipientId)
      throw new Problem("Include participants when assigning fields.");
    return item;
  });
  if (
    fields.reduce(
      (n, f) => n + pagesOf(f, counts[f.fileIndex ?? 0]).length,
      0,
    ) > 1200
  )
    throw new Problem("Use at most 1,200 field positions.");
  if (requireComplete) {
    for (const id of people ? signers.map((s) => s.id) : [undefined]) {
      if (
        !fields.some(
          (f) =>
            f.recipientId === id &&
            ["signature", "initials"].includes(f.type ?? "signature"),
        )
      )
        throw new Problem(
          "Place a signature or initials field for every signer.",
        );
    }
  }
  return { ...data, fields };
}
