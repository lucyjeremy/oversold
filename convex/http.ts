import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { MAX_SOURCE } from "../shared/compile";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

/** For coding agents: POST a checkout to /api/exams, then poll /api/exams/<slug>. */
const http = httpRouter();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
  });

http.route({
  path: "/exams",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const source = await request.text();
    if (source.length > MAX_SOURCE) return json({ error: `Keep it under ${MAX_SOURCE} characters.` }, 413);
    try {
      const slug = await ctx.runMutation(internal.exams.startFromApi, { source });
      const { origin } = new URL(request.url);
      return json({ slug, status: `${origin}/api/exams/${slug}`, receipt: `${origin}/r/${slug}` }, 202);
    } catch (error) {
      if (error instanceof ConvexError) {
        return json({ error: error.data }, String(error.data).startsWith("The box office is busy") ? 429 : 400);
      }
      throw error;
    }
  }),
});

http.route({
  pathPrefix: "/exams/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const slug = new URL(request.url).pathname.split("/").pop() ?? "";
    const exam = await ctx.runQuery(internal.exams.getForApi, { slug });
    return exam ? json(exam) : json({ error: "No receipt with that number." }, 404);
  }),
});

export default http;
