import type { Doc } from "@/convex/_generated/dataModel";
export type Item = Omit<
  Doc<"documents">,
  "attachments" | "original" | "signed" | "mailId" | "layers" | "partialHash"
>;
export type Field = Item["fields"][number];
export type RecipientView = Pick<
  Item,
  | "title"
  | "name"
  | "email"
  | "pages"
  | "fields"
  | "state"
  | "expires"
  | "sources"
  | "deleteAt"
> & {
  canDownload: boolean;
  signers: { name: string; signedAt?: number }[];
  role?: "reviewer" | "signer" | "receiver";
  signedAt?: number;
  receive?: boolean;
};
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
