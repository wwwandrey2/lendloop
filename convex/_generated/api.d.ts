import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import type * as admin from "../admin.js";
import type * as delivery from "../delivery.js";
import type * as integrations from "../integrations.js";
import type * as loans from "../loans.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  delivery: typeof delivery;
  integrations: typeof integrations;
  loans: typeof loans;
  tools: typeof tools;
  users: typeof users;
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
