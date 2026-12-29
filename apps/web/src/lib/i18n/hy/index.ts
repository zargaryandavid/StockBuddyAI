import account from "./account";
import admin from "./admin";
import analysis from "./analysis";
import api from "./api";
import common from "./common";
import education from "./education";
import fire from "./fire";
import library from "./library";
import portfolio from "./portfolio";
import today from "./today";
import watchlist from "./watchlist";

/** All Armenian text, merged from one file per area of the app. */
export const hy: Record<string, string> = {
  ...common,
  ...portfolio,
  ...fire,
  ...analysis,
  ...account,
  ...admin,
  ...education,
  ...library,
  ...api,
  ...today,
  ...watchlist,
};
