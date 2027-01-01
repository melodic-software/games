/** Host browser profile segments that automated runs must never open or mutate. */
export const hostBrowserProfilePattern =
  /(?:(?:google[\\/]+chrome|microsoft[\\/]+edge)(?: (?:beta|dev|sxs))?|chromium)[\\/]+user data|\.config[\\/]+(?:google-chrome|chromium|microsoft-edge)|application support[\\/]+(?:google[\\/]+chrome|microsoft edge|chromium)/i;
