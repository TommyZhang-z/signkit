import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const jobs = cronJobs();
jobs.interval(
  "Expire documents and uploads",
  { minutes: 15 },
  internal.cleanup.sweep,
);
export default jobs;
