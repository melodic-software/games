export type Fault =
  "lost-request" | "lost-answer" | "page" | "unauthorized" | "rate-limited" | "refused" | "sign-in";
export const faults: readonly Fault[] = [
  "lost-request",
  "lost-answer",
  "page",
  "unauthorized",
  "rate-limited",
  "refused",
];

export interface Attachment {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytesBase64: string;
}
export interface Entry {
  readonly id: string;
  readonly repository: string;
  readonly targetNumber?: number;
  readonly message: string;
  readonly pagePath?: string;
  readonly viewport?: string;
  readonly attachments?: readonly Attachment[];
  readonly pageState?: unknown;
}
export interface Answer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}
const json = (status: number, said: object, more = {}): Answer => ({
  status,
  headers: { "content-type": "application/json", ...more },
  body: JSON.stringify(said),
});

const longestPath = 240;
const cut = (path: string): string => path.slice(0, longestPath).replace(/%[0-9A-Fa-f]?$/, "");
const safePath = /^\/(?:[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]|%[0-9A-Fa-f]{2})*$/u;
const isSafe = (path: string): boolean =>
  safePath.test(cut(path)) && !cut(path).split(/[/?#]/).includes("..");
const mostAttachments = 3;
const mostBytes = 2_097_152;
const firstBytes: Readonly<Record<string, RegExp>> = {
  "image/png": /^89504e470d0a1a0a/,
  "image/jpeg": /^ffd8ff/,
  "image/webp": /^52494646.{8}57454250/,
};
function isPicture({ filename, mimeType, bytesBase64 }: Attachment): boolean {
  const bytes = Buffer.from(bytesBase64, "base64");
  return (
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(filename) &&
    !filename.includes("..") &&
    bytes.length <= mostBytes &&
    (firstBytes[mimeType]?.test(bytes.toString("hex", 0, 12)) ?? false)
  );
}
function mistakesIn(entry: Entry): readonly string[] {
  const { id, repository, message, pagePath = "/", viewport = "10x10", attachments = [] } = entry;
  return [
    ...(typeof id === "string" && id !== "" ? [] : ["id must be a non-empty string"]),
    ...(repository.includes("/") ? [] : ["repository"]),
    ...(message.trim() ? [] : ["message must be non-empty"]),
    ...(isSafe(pagePath) ? [] : ["pagePath"]),
    ...(/^[1-9]\d{1,4}x[1-9]\d{1,4}$/.test(viewport) ? [] : ["viewport"]),
    ...(attachments.length <= mostAttachments && attachments.every(isPicture)
      ? []
      : ["attachments"]),
  ];
}

export function smallService() {
  const entries: Entry[] = [];
  const waitingFaults: Fault[] = [];
  const takes: { pictures: boolean; state: "kept" | "ignored" | "refused" } = {
    pictures: true,
    state: "kept",
  };
  const nameOf = ({ id, repository, targetNumber }: Entry): string =>
    [repository, targetNumber, id].join();
  function store(entry: Entry): Answer {
    const mistakes = mistakesIn(entry);
    if (mistakes.length > 0) {
      return json(400, { ok: false, errors: mistakes });
    }
    if (entry.attachments && !takes.pictures) {
      return json(400, { ok: false, errors: ["Attachments are not enabled on this ingress"] });
    }
    if (entry.pageState !== undefined && takes.state === "refused") {
      return json(400, { ok: false, errors: ["pageState is not known here"] });
    }
    const { pageState, ...others } = entry;
    const known = entries.find((one) => nameOf(one) === nameOf(entry));
    const stored: Entry = known ?? (takes.state === "kept" ? entry : others);
    if (!known) {
      entries.push(stored);
    }
    const isStateKept = pageState !== undefined && stored.pageState !== undefined;
    return json(201, { ok: true, id: nameOf(entry), ...(isStateKept && { pageState: true }) });
  }
  return {
    entries,
    faults: waitingFaults,
    takes,
    answer(body: string): Answer | undefined {
      const entry = JSON.parse(body) as Entry;
      switch (waitingFaults.shift()) {
        case "lost-request":
          return undefined;
        case "lost-answer":
          store(entry);
          return undefined;
        case "page":
          return { status: 200, headers: { "content-type": "text/html" }, body: "<h1>Hello</h1>" };
        case "unauthorized":
          return json(403, { ok: false, error: "forbidden" });
        case "rate-limited":
          return json(429, { ok: false, error: "rate limited" }, { "retry-after": "60" });
        case "sign-in":
          return { status: 302, headers: { location: "https://sign-in.invalid/" }, body: "" };
        case "refused":
          return json(400, { ok: false, errors: ["message"] });
        default:
          return store(entry);
      }
    },
  };
}
export type SmallService = ReturnType<typeof smallService>;
