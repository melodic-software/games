import type { RedactorPolicy } from "./policy.ts";
import type { FindingCategory } from "./ports.ts";

export interface BuiltinRule {
  readonly id: string;
  readonly category: FindingCategory;
  readonly regex: RegExp;
  readonly group?: number;
  readonly accept?: (matched: string, fullText: string, endIndex: number) => boolean;
}

const NOREPLY = /^(?:noreply@|\d+\+[^@]+@users\.noreply\.github\.com$)/i;

export const SECRET_RULES: readonly BuiltinRule[] = [
  {
    id: "pem-private-key",
    category: "secret",
    regex:
      /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|(?![\s\S]))/dg,
  },
  {
    id: "url-credential",
    category: "secret",
    regex:
      /(?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]+:((?!\[REDACTED[:\]])[^\s@]{4,})@/dgi,
    group: 1,
  },
  {
    id: "bearer-token",
    category: "secret",
    regex: /\bBearer[ \t]+((?!\[REDACTED[:\]])[A-Za-z0-9._~+/=-]{12,})/dgi,
    group: 1,
  },
  {
    id: "basic-auth",
    category: "secret",
    regex:
      /\bAuthorization["']?\s*[:=]\s*["']?Basic[ \t]+((?!\[REDACTED[:\]])[A-Za-z0-9+/=]{12,})/dgi,
    group: 1,
  },
  {
    id: "github-token",
    category: "secret",
    regex:
      /\b(?:ghs_[A-Za-z0-9._-]{36,}|gh[pousr]_[0-9A-Za-z]{36,}|github_pat_[0-9A-Za-z_]{22,})\b/dg,
  },
  {
    id: "anthropic-api-key",
    category: "secret",
    regex: /\bsk-ant-(?:api03-|admin01-|oat0[12]-)?[A-Za-z0-9_-]{20,}\b/dg,
  },
  {
    id: "openai-api-key",
    category: "secret",
    regex: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/dg,
  },
  {
    id: "aws-access-key",
    category: "secret",
    regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/dg,
  },
  {
    id: "slack-token",
    category: "secret",
    regex: /\bxox[abposr]-[0-9A-Za-z-]{10,}\b/dg,
  },
  {
    id: "stripe-key",
    category: "secret",
    regex: /\b[sr]k_(?:test|live|prod)_[0-9A-Za-z]{10,}\b/dg,
  },
  {
    id: "google-api-key",
    category: "secret",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/dg,
  },
  {
    id: "npm-token",
    category: "secret",
    regex: /\bnpm_[A-Za-z0-9]{36}\b/dg,
  },
  {
    id: "jwt-token",
    category: "secret",
    regex: /\beyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\b/dg,
  },
];

export const PII_RULES: Readonly<
  Record<keyof Omit<RedactorPolicy["pii"], "enabled">, BuiltinRule>
> = {
  homePaths: {
    id: "home-path",
    category: "pii",
    regex: new RegExp(
      `(?<![\\w.~-])(?:(?:[A-Za-z]:|\\/mnt\\/[a-z])(?:\\\\+|\\/)Users|\\/(?:${"home"}|Users))(?:\\\\+|\\/)[^\\\\/\\s"'\`<>|:*?,;()[\\]{}]+`,
      "gd",
    ),
  },
  emails: {
    id: "email-address",
    category: "pii",
    regex: /(?<![\w.%+-])[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/dg,
    accept: (matched, full, end) =>
      !NOREPLY.test(matched) && !(/^git@/i.test(matched) && full[end] === ":"),
  },
  privateIps: {
    id: "private-ipv4",
    category: "pii",
    regex:
      /(?<![\w.])(?:10(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){2}|192\.168(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){2}|169\.254(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){2})(?!\.?\d|\w)/dg,
  },
  privateHosts: {
    id: "private-hostname",
    category: "pii",
    regex: /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|internal|lan|home\.arpa|ts\.net)\b(?![.-])/dgi,
  },
};
