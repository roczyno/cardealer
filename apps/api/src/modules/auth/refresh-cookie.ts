import { REFRESH_COOKIE_NAME, REFRESH_PATH } from "@cardealer/contracts";
import type { CookieOptions, Response } from "express";
import type { Config } from "../../config.ts";

/** The refresh token is only ever sent to the refresh endpoint, and is unreadable by scripts. */
export const refreshCookieOptions = (config: Pick<Config, "REFRESH_COOKIE_SAME_SITE">): CookieOptions => ({
  httpOnly: true,
  secure: true,
  sameSite: config.REFRESH_COOKIE_SAME_SITE,
  path: REFRESH_PATH,
});

/** Removes the refresh cookie from the browser (log out, a refused refresh, account deletion). */
export const clearRefreshCookie = (res: Response, config: Pick<Config, "REFRESH_COOKIE_SAME_SITE">) =>
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(config));
