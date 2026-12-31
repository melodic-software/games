import { masked, withoutTyped } from "./mask.ts";

const secret =
  /token|secret|passw|pwd|auth|session|signature|credential|(?:^|[_-])(?:key|sig|code)$|apikey/i;
const veil = "hidden";

function withoutSecretFields(text: string): string {
  return text.replaceAll(/([^?&#=]+)=([^&#]*)/g, (whole, name: string) =>
    secret.test(name) ? `${name}=${veil}` : whole,
  );
}

export function pageAt(address: string): string {
  if (!URL.canParse(address)) {
    return address;
  }
  const url = new URL(address);
  if (!/^#[/!]/.test(url.hash)) {
    url.hash = "";
  }
  return url.href;
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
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

export function withoutQuery(address: string): string {
  if (!URL.canParse(address)) {
    return "";
  }
  const url = new URL(address);
  if (url.protocol === "data:") {
    return url.protocol;
  }
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = /^#[/!]/.test(url.hash) ? url.hash.replace(/\?.*/, "") : "";
  return url.href;
}

export function recordedAddress(address: string, typed: readonly string[] = []): string {
  const bare = withoutQuery(address);
  if (!URL.canParse(bare)) {
    return bare;
  }
  const url = new URL(bare);
  url.pathname = withoutSecretParts(url.pathname, typed);
  url.hash = withoutSecretParts(url.hash, typed);
  return url.href;
}

const withoutValuesIn = (text: string): string =>
  text.replaceAll(/[^?&#]+/g, (part) => part.replace(/^([^=]*=)?.*$/s, `$1${veil}`));

export function withoutValues(address: string): string {
  const url = new URL(address);
  url.search = withoutValuesIn(url.search);
  url.hash = withoutValuesIn(url.hash);
  return url.href;
}

export function withoutSecrets(address: string): string {
  if (!URL.canParse(address)) {
    return address;
  }
  const url = new URL(address);
  url.username = "";
  url.password = "";
  url.search = withoutSecretFields(url.search);
  url.hash = withoutSecretFields(url.hash);
  return url.href;
}
