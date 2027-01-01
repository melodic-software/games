const isControlCode = (code: number): boolean => code <= 0x1f || (code >= 0x7f && code <= 0x9f);

function containsControlChar(text: string): boolean {
  for (let idx = 0; idx < text.length; idx += 1) {
    if (isControlCode(text.charCodeAt(idx))) {
      return true;
    }
  }
  return false;
}

function skipCsiEnd(text: string, start: number): number {
  for (let idx = start + 2; idx < text.length; idx += 1) {
    const code = text.charCodeAt(idx);
    if (code >= 0x40 && code <= 0x7e) {
      return idx + 1;
    }
  }
  return text.length;
}

function skipOscEnd(text: string, start: number): number {
  for (let idx = start + 2; idx < text.length; idx += 1) {
    if (text.charCodeAt(idx) === 0x07) {
      return idx + 1;
    }
    if (text.charCodeAt(idx) === 0x1b && text.charCodeAt(idx + 1) === 0x5c) {
      return idx + 2;
    }
  }
  return text.length;
}

function skipEscapeEnd(text: string, start: number): number {
  const next = text.charCodeAt(start + 1);
  if (next === 0x5b) {
    return skipCsiEnd(text, start);
  }
  if (next === 0x5d) {
    return skipOscEnd(text, start);
  }
  return Math.min(start + 2, text.length);
}

export function sanitizeText(text: string): string {
  let out = "";
  for (let idx = 0; idx < text.length; ) {
    const code = text.charCodeAt(idx);
    if (code === 0x1b) {
      idx = skipEscapeEnd(text, idx);
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " ";
      idx += 1;
    } else {
      if (!isControlCode(code)) {
        out += text[idx];
      }
      idx += 1;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

export const installBodyOf = (hint: string): string =>
  sanitizeText(hint)
    .replace(/^install:\s*/i, "")
    .trim();

export function normalizeInstallHint(installHint: string): string {
  const body = installBodyOf(installHint);
  if (body.length === 0) {
    throw new Error("installHint must include non-empty installation instructions.");
  }
  return `Install: ${body}`;
}

export function requireCleanField(value: unknown, field: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Invalid dependency spec (${label}): "${field}" must be a non-empty string.`);
  }
  if (containsControlChar(value)) {
    throw new Error(
      `Invalid dependency spec (${label}): "${field}" must not contain control characters.`,
    );
  }
  return value.trim();
}
