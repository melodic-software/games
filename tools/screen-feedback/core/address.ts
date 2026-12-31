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
