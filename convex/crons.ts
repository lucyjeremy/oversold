import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("remove old live rounds", { hours: 1 }, internal.live.removeOld, {});
crons.interval("remove old receipts", { hours: 24 }, internal.exams.removeOld, {});
export default crons;
