import type { Doc } from "@/convex/_generated/dataModel";
export type Item = Omit<Doc<"documents">, "original" | "signed" | "mailId">;
export type Field = Item["fields"][number];
export type RecipientView = Pick<
  Item,
  "title" | "name" | "email" | "pages" | "fields" | "state" | "expires"
>;
export function status(d: Item) {
  if (d.state === "pending" && d.expires! <= Date.now()) return "Expired";
  return {
    pending: "Waiting",
    completed: "Completed",
    draft: "Draft",
    void: "Revoked",
    expired: "Expired",
  }[d.state];
}
export const MAX = 20 * 1024 * 1024;
