/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as cleanup from "../cleanup.js";
import type * as crons from "../crons.js";
import type * as database from "../database.js";
import type * as databaseQueries from "../databaseQueries.js";
import type * as haltQueries from "../haltQueries.js";
import type * as halts from "../halts.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as lib_config from "../lib/config.js";
import type * as lib_haltUtils from "../lib/haltUtils.js";
import type * as lib_market from "../lib/market.js";
import type * as lib_scannerHelpers from "../lib/scannerHelpers.js";
import type * as lib_tradierApi from "../lib/tradierApi.js";
import type * as market from "../market.js";
import type * as momentum from "../momentum.js";
import type * as news from "../news.js";
import type * as newsQueries from "../newsQueries.js";
import type * as notifications from "../notifications.js";
import type * as notificationsQueries from "../notificationsQueries.js";
import type * as rapid from "../rapid.js";
import type * as scannerSettings from "../scannerSettings.js";
import type * as scanning from "../scanning.js";
import type * as scanningQueries from "../scanningQueries.js";
import type * as shortInterest from "../shortInterest.js";
import type * as streaming from "../streaming.js";
import type * as streamingScanner from "../streamingScanner.js";
import type * as tradier from "../tradier.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  cleanup: typeof cleanup;
  crons: typeof crons;
  database: typeof database;
  databaseQueries: typeof databaseQueries;
  haltQueries: typeof haltQueries;
  halts: typeof halts;
  health: typeof health;
  http: typeof http;
  "lib/config": typeof lib_config;
  "lib/haltUtils": typeof lib_haltUtils;
  "lib/market": typeof lib_market;
  "lib/scannerHelpers": typeof lib_scannerHelpers;
  "lib/tradierApi": typeof lib_tradierApi;
  market: typeof market;
  momentum: typeof momentum;
  news: typeof news;
  newsQueries: typeof newsQueries;
  notifications: typeof notifications;
  notificationsQueries: typeof notificationsQueries;
  rapid: typeof rapid;
  scannerSettings: typeof scannerSettings;
  scanning: typeof scanning;
  scanningQueries: typeof scanningQueries;
  shortInterest: typeof shortInterest;
  streaming: typeof streaming;
  streamingScanner: typeof streamingScanner;
  tradier: typeof tradier;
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

export declare const components: {};
