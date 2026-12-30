export interface PreferredCapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: "gh event listen";
  readonly fallback: "etag-304-polling";
  readonly reason: string;
  readonly tradeOff: string;
  readonly installHint: string;
}

export type EventListenFallbackKind =
  | "subscription-limit"
  | "unsupported-subcommand"
  | "preview-unavailable"
  | "http-forbidden"
  | "http-not-found"
  | "transient";

export type EventListenFallbackClassification =
  | {
      readonly fallback: true;
      readonly kind: Exclude<EventListenFallbackKind, "transient">;
      readonly advisory: PreferredCapabilityAdvisory;
    }
  | {
      readonly fallback: false;
      readonly kind: "transient";
      readonly advisory?: undefined;
    };

const EVENT_LISTEN_TIMEOUT_EXIT_CODE = 8;
const MAX_REASON_DETAIL_CHARS = 240;

const POLLING_TRADE_OFF =
  "Polling falls back to conditional ETag/304 status checks at the configured interval, increasing change-detection latency compared with live push events.";

const SUBSCRIPTION_LIMIT_PATTERN =
  /errsubscriptionlimit|\bsubscription limit\b|too many subscriptions|max(?:imum)?(?: number of)? subscriptions/i;
const UNSUPPORTED_COMMAND_PATTERN =
  /unknown command\b|unknown subcommand\b|not a gh command\b|command not found\b|unrecognized command\b/i;
const PREVIEW_UNAVAILABLE_PATTERN =
  /\bpreview\b|\bwaitlist\b|not enabled|not enrolled|early access|feature flag|(?:private|limited) beta/i;
const HTTP_FORBIDDEN_PATTERN =
  /\bhttp\s*403\b|\b403\b[^\n]*\bforbidden\b|\bstatus(?:\s+code)?\s*403\b/i;
const HTTP_NOT_FOUND_PATTERN =
  /\bhttp\s*404\b|\b404\b[^\n]*\bnot found\b|\bstatus(?:\s+code)?\s*404\b/i;
const RATE_LIMIT_PATTERN = /rate limit|secondary rate limit|abuse detection/i;

function summarizeDetail(stderr: string): string {
  const normalized = stderr.trim().replace(/\s+/g, " ");
  if (normalized.length <= MAX_REASON_DETAIL_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_REASON_DETAIL_CHARS - 3)}...`;
}

function buildAdvisory(reason: string, installHint: string): PreferredCapabilityAdvisory {
  return {
    code: "preferred_unavailable",
    preferred: "gh event listen",
    fallback: "etag-304-polling",
    reason,
    tradeOff: POLLING_TRADE_OFF,
    installHint,
  };
}

export function classifyEventListenFallback(
  stderr: string,
  exitCode: number,
): EventListenFallbackClassification {
  if (exitCode === 0 || exitCode === EVENT_LISTEN_TIMEOUT_EXIT_CODE) {
    return { fallback: false, kind: "transient" };
  }
  const detail = summarizeDetail(stderr);
  if (detail.length === 0) {
    return { fallback: false, kind: "transient" };
  }

  if (SUBSCRIPTION_LIMIT_PATTERN.test(detail)) {
    return {
      fallback: true,
      kind: "subscription-limit",
      advisory: buildAdvisory(
        `GitHub Event Streams subscription limit reached (${detail}).`,
        "Install: prune stale subscriptions with `gh event subscription list` and `gh event subscription delete <id>`, or wait for unused subscriptions to expire.",
      ),
    };
  }

  if (UNSUPPORTED_COMMAND_PATTERN.test(detail)) {
    return {
      fallback: true,
      kind: "unsupported-subcommand",
      advisory: buildAdvisory(
        `gh event listen subcommand is unavailable (${detail}).`,
        "Install: upgrade GitHub CLI (`gh`) to a release supporting `gh event listen` and enroll the account in GitHub Event Streams.",
      ),
    };
  }

  if (RATE_LIMIT_PATTERN.test(detail)) {
    return { fallback: false, kind: "transient" };
  }

  if (PREVIEW_UNAVAILABLE_PATTERN.test(detail)) {
    return {
      fallback: true,
      kind: "preview-unavailable",
      advisory: buildAdvisory(
        `GitHub Event Streams preview is unavailable (${detail}).`,
        "Install: enroll this account in the GitHub Event Streams preview and update GitHub CLI (`gh`).",
      ),
    };
  }

  if (HTTP_FORBIDDEN_PATTERN.test(detail)) {
    return {
      fallback: true,
      kind: "http-forbidden",
      advisory: buildAdvisory(
        `gh event listen was refused with HTTP 403 (${detail}).`,
        "Install: verify `gh auth status` scopes and enroll this account in the GitHub Event Streams preview.",
      ),
    };
  }

  if (HTTP_NOT_FOUND_PATTERN.test(detail)) {
    return {
      fallback: true,
      kind: "http-not-found",
      advisory: buildAdvisory(
        `gh event listen endpoint returned HTTP 404 (${detail}).`,
        "Install: enable GitHub Event Streams preview access for this account or upgrade GitHub CLI (`gh`).",
      ),
    };
  }

  return { fallback: false, kind: "transient" };
}
