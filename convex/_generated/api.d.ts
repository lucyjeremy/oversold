/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as crons from "../crons.js";
import type * as exams from "../exams.js";
import type * as http from "../http.js";
import type * as lib_examRoom from "../lib/examRoom.js";
import type * as lib_judge from "../lib/judge.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_validators from "../lib/validators.js";
import type * as live from "../live.js";
import type * as mechanic from "../mechanic.js";
import type * as plug from "../plug.js";
import type * as repairs from "../repairs.js";
import type * as sandbox from "../sandbox.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  exams: typeof exams;
  http: typeof http;
  "lib/examRoom": typeof lib_examRoom;
  "lib/judge": typeof lib_judge;
  "lib/limits": typeof lib_limits;
  "lib/validators": typeof lib_validators;
  live: typeof live;
  mechanic: typeof mechanic;
  plug: typeof plug;
  repairs: typeof repairs;
  sandbox: typeof sandbox;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
