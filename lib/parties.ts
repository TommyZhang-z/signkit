export const kinds = ["signature", "initials", "name", "date", "text"] as const;
export const roles = ["signer", "reviewer", "receiver"] as const;
export type Kind = (typeof kinds)[number];
export type Person = {
  id: string;
  name: string;
  email: string;
  role: (typeof roles)[number];
  receive?: boolean;
  signedAt?: number;
  viewedAt?: number;
  sentAt?: number;
  copyAt?: number;
  lastAttempt?: number;
  attempts?: number;
};
export type Box = {
  fileIndex?: number;
  page: number;
  pages?: "all" | number[];
  x: number;
  y: number;
  w: number;
  h: number;
  type?: Kind;
  recipientId?: string;
  label?: string;
};
export const labels: Record<Kind, string> = {
  signature: "Signature",
  initials: "Initials",
  name: "Name",
  date: "Date",
  text: "Text",
};
export function pagesOf(f: Box, total: number) {
  return f.pages === "all"
    ? Array.from({ length: total }, (_, i) => i + 1)
    : (f.pages ?? [f.page]);
}
export function ordered(fields: Box[], total: number | number[]) {
  return fields
    .flatMap((f, index) =>
      pagesOf(
        f,
        typeof total === "number" ? total : total[f.fileIndex ?? 0],
      ).map((page) => ({ ...f, page, index })),
    )
    .sort(
      (a, b) =>
        (a.fileIndex ?? 0) - (b.fileIndex ?? 0) ||
        a.page - b.page ||
        a.y - b.y ||
        a.x - b.x ||
        a.index - b.index,
    );
}
export const receives = (p: Person) =>
  p.role === "receiver" || p.role === "signer" || !!p.receive;
export const canView = (p: Person, completed: boolean) =>
  completed ? receives(p) : p.role !== "receiver";
