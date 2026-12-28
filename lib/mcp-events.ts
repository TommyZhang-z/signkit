import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import * as b from "./backend";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { catalog, names } from "./event-catalog";
import { verifyCallback, callbackTarget } from "./webhook";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const destination = z.object({
  mode: z.literal("webhook"),
  url: z.string().max(2048),
});
const identity = z.object({
  name: z.enum(names),
  arguments: z
    .object({ envelope_id: b.idSchema.optional() })
    .strict()
    .default({}),
  delivery: destination,
});
const subscribe = identity.extend({
  delivery: destination.extend({
    secret: z
      .string()
      .regex(/^whsec_[A-Za-z0-9+/]{32,88}={0,2}$/)
      .refine((s) => {
        const raw = Buffer.from(s.slice(6), "base64");
        return (
          raw.length >= 24 &&
          raw.length <= 64 &&
          s.slice(6) === raw.toString("base64")
        );
      }),
  }),
  ttlMs: z.number().int().positive().nullable().optional(),
  cursor: z.null().optional(),
});
const invalid = () =>
  new McpError(-32602, "Invalid event, filter or webhook parameters.");
const failed = (reason: string) =>
  new McpError(-32015, "CallbackEndpointError", { reason });
export function registerEvents(
  m: McpServer,
  tenant: string | null,
  principal: string,
) {
  const parent =
    principal === "owner"
      ? "owner:" + digest(b.env("SIGNKIT_MCP_KEY"))
      : principal;
  const server = m.server;
  server.registerCapabilities({ events: {} } as Parameters<
    typeof server.registerCapabilities
  >[0]);
  server.setRequestHandler(
    z.object({
      method: z.literal("events/list"),
      params: z.unknown().optional(),
    }),
    async () => ({ events: catalog }),
  );
  for (const method of ["events/subscribe", "events/unsubscribe"] as const) {
    server.setRequestHandler(
      z.object({ method: z.literal(method), params: z.unknown().optional() }),
      async ({ params }) => {
        if (!tenant) throw invalid();
        const parsed = identity.safeParse(params);
        if (!parsed.success) throw invalid();
        const {
          name,
          arguments: { envelope_id },
          delivery,
        } = parsed.data;
        let url: string;
        try {
          url = callbackTarget(delivery.url).href;
        } catch {
          throw failed("invalid_destination");
        }
        const sid =
          "sub_" +
          digest(
            JSON.stringify([tenant, parent, url, name, envelope_id ?? null]),
          );
        const auth = { ...b.auth(), tenant, parent };
        const c = b.client();
        if (method === "events/unsubscribe") {
          await c.mutation(api.events.unsubscribe, { ...auth, sid });
          return {};
        }
        const request = subscribe.safeParse(params);
        if (!request.success) throw invalid();
        const {
          delivery: { secret },
          ttlMs,
        } = request.data;
        if (envelope_id) {
          try {
            await b.get(tenant, envelope_id);
          } catch {
            throw invalid();
          }
        }
        const cached = await c.query(api.events.verified, {
          ...auth,
          url,
          now: Date.now(),
        });
        if (!cached) {
          try {
            await verifyCallback({ url, secret, sid });
          } catch (e) {
            throw failed(
              e instanceof Error && e.name === "AbortError"
                ? "timeout"
                : "challenge_failed",
            );
          }
        }
        try {
          const until = await c.mutation(api.events.subscribe, {
            ...auth,
            sid,
            url,
            secret,
            name,
            filter: envelope_id as Id<"documents"> | undefined,
            verifiedAt: cached ?? Date.now(),
            ttl: ttlMs ?? 86400000,
          });
          return {
            id: sid,
            refreshBefore: new Date(until).toISOString(),
            cursor: null,
            truncated: false,
          };
        } catch {
          throw new McpError(
            -32603,
            "Unable to store subscription. Check account limits.",
          );
        }
      },
    );
  }
}
