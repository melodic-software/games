import { tryStorage } from "../saving/try-storage.ts";

const sizes = ["normal", "large", "largest"] as const;
type LetterSize = (typeof sizes)[number];
const movements = ["normal", "less"] as const;
type Movement = (typeof movements)[number];

const larger: Readonly<Record<LetterSize, number>> = { normal: 1, large: 1.15, largest: 1.32 };
const place = "screen-parts";

/** How large the letters are and how much moves, as this person likes it. The browser remembers it. */
export interface Comfort {
  readonly size: LetterSize;
  readonly movement: Movement;
  setSize(size: LetterSize): void;
  setMovement(movement: Movement): void;
}
type Liked = Pick<Comfort, "size" | "movement">;

const hosts = new Set<HTMLElement>();
let liked: Liked | undefined;

function remembered(): Liked {
  const kept: unknown = tryStorage((storage) => JSON.parse(storage.getItem(place) ?? "{}"), {});
  const before: Readonly<Record<string, unknown>> =
    typeof kept === "object" && kept !== null ? { ...kept } : {};
  const asked = new URLSearchParams(location.search).get("letters");
  return {
    size:
      sizes.find((one) => one === asked) ?? sizes.find((one) => one === before["size"]) ?? "normal",
    movement: movements.find((one) => one === before["movement"]) ?? "normal",
  };
}

const likedNow = (): Liked => {
  liked ??= remembered();
  return liked;
};

function dress(host: HTMLElement): void {
  const { size, movement } = likedNow();
  host.style.setProperty("--larger", String(larger[size]));
  host.dataset["movement"] = movement;
}

function choose(different: Partial<Liked>): void {
  liked = { ...likedNow(), ...different };
  hosts.forEach(dress);
  tryStorage((storage) => storage.setItem(place, JSON.stringify(liked)), undefined);
  dispatchEvent(new Event("resize"));
}

/** One for the whole page, because a person does not choose it again for every screen. */
export const comfort: Comfort = {
  get size() {
    return likedNow().size;
  },
  get movement() {
    return likedNow().movement;
  },
  setSize: (size) => choose({ size }),
  setMovement: (movement) => choose({ movement }),
};

/** Keeps a screen as this person likes it. Answers with a way to end that. */
export function keepComfortable(host: HTMLElement): () => void {
  hosts.add(host);
  dress(host);
  return () => {
    hosts.delete(host);
  };
}
