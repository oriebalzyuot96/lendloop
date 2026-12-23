import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "resume stalled notifications",
  { minutes: 10 },
  internal.notifications.resumeStalled,
  {},
);

export default crons;
