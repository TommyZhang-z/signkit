"use node";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { postWebhook } from "../lib/webhook";
export const send = internalAction({
  args: { job: v.id("eventOutbox"), attempt: v.number() },
  handler: async (ctx, a): Promise<void> => {
    const data = await ctx.runQuery(internal.events.read, a);
    let status = 204;
    if (data) {
      const { sub, job } = data;
      const eventId = "evt_" + job._id;
      try {
        const res = await postWebhook(sub, eventId, {
          eventId,
          name: job.name,
          timestamp: new Date(job.at).toISOString(),
          cursor: null,
          data: { envelope_id: job.envelope, recipient_id: job.recipient },
        });
        status = res.status;
      } catch {
        status = 0;
      }
    }
    await ctx.runMutation(internal.events.finish, { ...a, status });
  },
});
