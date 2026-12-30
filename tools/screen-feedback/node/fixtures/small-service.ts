/** What goes wrong with one request. */
export type Fault = "lost-request" | "lost-answer" | "page" | "denied" | "full" | "refused";
export const faults: readonly Fault[] = [
  "lost-request",
  "lost-answer",
  "page",
  "denied",
  "full",
  "refused",
];

export interface Entry {
  readonly id: string;
  readonly repository: string;
  readonly targetNumber?: number;
  readonly message: string;
  readonly pagePath?: string;
  readonly viewport?: string;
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

const path = /^\/(?:[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]|%[0-9A-Fa-f]{2}){0,239}$/u;
function mistakesIn({ id, repository, message, pagePath = "/", viewport = "10x10" }: Entry) {
  return [
    ...(typeof id === "string" && id !== "" ? [] : ["id must be a non-empty string"]),
    ...(repository.includes("/") ? [] : ["repository"]),
    ...(message.trim() ? [] : ["message must be non-empty"]),
    ...(path.test(pagePath) ? [] : ["pagePath"]),
    ...(/^[1-9]\d{1,4}x[1-9]\d{1,4}$/.test(viewport) ? [] : ["viewport"]),
  ];
}

/** Takes comments by the rules of the real service: who sends one id twice to one target gets the first entry again. */
export function smallService() {
  const entries: Entry[] = [];
  const waitingFaults: Fault[] = [];
  const nameOf = ({ id, repository, targetNumber }: Entry): string =>
    [repository, targetNumber, id].join();
  function store(entry: Entry): Answer {
    const mistakes = mistakesIn(entry);
    if (mistakes.length > 0) {
      return json(400, { ok: false, errors: mistakes });
    }
    if (!entries.some((one) => nameOf(one) === nameOf(entry))) {
      entries.push(entry);
    }
    return json(201, { ok: true, id: nameOf(entry) });
  }
  return {
    entries,
    faults: waitingFaults,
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
        case "denied":
          return json(403, { ok: false, error: "forbidden" });
        case "full":
          return json(429, { ok: false, error: "rate limited" }, { "retry-after": "60" });
        case "refused":
          return json(400, { ok: false, errors: ["message"] });
        default:
          return store(entry);
      }
    },
  };
}
export type SmallService = ReturnType<typeof smallService>;
