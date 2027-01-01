import { masked, withoutKeys, withoutTyped } from "./mask.ts";

const secret =
  /token|secret|passw|pwd|auth|session|signature|credential|jwt|saml|assertion|(?:^|[_-])(?:key|sig|code|otp|sid)$|(?:api|access)key/i;
const veil = "hidden";
const anyUrl = /[a-z][a-z\d+.-]*:\/\/[^\s"]+/gi;

export function pageAt(url: string): string {
  if (!URL.canParse(url)) {
    return url;
  }
  const parsed = new URL(url);
  if (!/^#[/!]/.test(parsed.hash)) {
    parsed.hash = "";
  }
  return parsed.href;
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
function withoutSecretIn(name: string, value: string): string {
  if (secret.test(name)) {
    return veil;
  }
  const plain = decoded(value);
  const safe = withoutKeys(withoutSecretFields(plain), veil);
  return safe === plain ? value : encodeURIComponent(safe);
}
function withoutSecretFields(text: string): string {
  return text.replaceAll(
    /([^?&#=]+)=([^&#]*)/g,
    (_, name: string, value: string) => `${name}=${withoutSecretIn(name, value)}`,
  );
}
const withoutSecretParts = (path: string, typed: readonly string[]): string =>
  withoutTyped(path, typed, veil)
    .split("/")
    .map((part) => {
      const read = decoded(part);
      const shown = masked(read, veil);
      return shown === read ? part : encodeURI(shown);
    })
    .join("/");

export function withoutQuery(url: string): string {
  if (!URL.canParse(url)) {
    return "";
  }
  const parsed = new URL(url);
  if (parsed.protocol === "data:") {
    return parsed.protocol;
  }
  parsed.username = "";
  parsed.password = "";
  parsed.search = "";
  parsed.hash = /^#[/!]/.test(parsed.hash) ? parsed.hash.replace(/\?.*/, "") : "";
  return parsed.href;
}

export function recordedUrl(url: string, typed: readonly string[] = []): string {
  const bare = withoutQuery(url);
  if (!URL.canParse(bare)) {
    return bare;
  }
  const parsed = new URL(bare);
  parsed.pathname = withoutSecretParts(parsed.pathname, typed);
  parsed.hash = withoutSecretParts(parsed.hash, typed);
  return parsed.href;
}

const withoutValuesIn = (text: string): string =>
  text.replaceAll(/[^?&#]+/g, (part) => part.replace(/^([^=]*=)?.*$/s, `$1${veil}`));

export function withoutValues(url: string): string {
  const parsed = new URL(url);
  parsed.search = withoutValuesIn(parsed.search);
  parsed.hash = withoutValuesIn(parsed.hash);
  return parsed.href;
}

export const hasHiddenParts = (url: string): boolean =>
  url.split(/[?&#]/).some((part) => part.endsWith(`=${veil}`));

export function withoutSecrets(url: string): string {
  if (!URL.canParse(url)) {
    return url;
  }
  const parsed = new URL(url);
  parsed.username = "";
  parsed.password = "";
  parsed.search = withoutSecretFields(parsed.search);
  parsed.hash = withoutSecretFields(parsed.hash);
  return parsed.href;
}

export const withoutSecretsIn = (text: string): string =>
  text.replaceAll(anyUrl, (url) => withoutSecrets(url));
