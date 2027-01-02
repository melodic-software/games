/**
 * What a page that somebody else wrote may do in a frame of ours: run its own scripts and show what its
 * file holds. Connection-Allowlist shuts what the other policy leaves open, such as WebRTC and leaving
 * for another address, but only Chromium knows it. It names the page itself, or the page could not load again.
 */
export function rulesInFrame(own: URL): Map<string, string> {
  const ourOtherName = own.hostname === "localhost" ? "127.0.0.1" : "localhost";
  const rules = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    ...["img-src", "font-src", "media-src"].map((name) => `${name} data: blob:`),
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors http://${ourOtherName}:${own.port}`,
    "sandbox allow-scripts",
  ];
  return new Map([
    ["content-security-policy", rules.join("; ")],
    ["connection-allowlist", `("${own.href}")`],
  ]);
}
