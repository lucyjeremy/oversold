import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("remove old games", { hours: 1 }, internal.buy.removeOld, {});
crons.interval("remove old purchases", { hours: 1 }, internal.cure.removeOld, {});
crons.interval("close exams that never started", { minutes: 10 }, internal.exams.closeSilent, {});
crons.interval("tidy the repair bench", { minutes: 10 }, internal.repairs.tidy, {});
crons.interval("remove old receipts", { hours: 24 }, internal.exams.removeOld, {});
export default crons;
