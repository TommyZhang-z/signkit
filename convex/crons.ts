import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const jobs = cronJobs();
jobs.interval(
  "Expire documents and uploads",
  { minutes: 15 },
  internal.cleanup.sweep,
);
jobs.interval(
  "Clear expired subscriptions and recover interrupted deliveries",
  { minutes: 5 },
  internal.events.sweep,
);
export default jobs;
