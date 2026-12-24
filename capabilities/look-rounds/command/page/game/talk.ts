import type {
  Begin,
  Change,
  Escape,
  Failed,
  Key,
  Loading,
  Press,
  Ready,
  Rest,
  Shown,
} from "../../generated/look-talk.ts";

type Plain<Message> = Omit<Message, "format" | "version">;
type WithVariant<Message> = Omit<Plain<Message>, "variant"> & { readonly variant: unknown };
export type ToGame = WithVariant<Begin> | WithVariant<Change> | Plain<Press> | Plain<Rest>;
export type FromGame =
  Plain<Loading> | Plain<Ready> | Plain<Shown> | Plain<Key> | Plain<Escape> | Plain<Failed>;

/** The word in the address of the game that says where its side of the talk is found. */
export const talkWord = "look-round";

/**
 * The same server under the other name of this computer. A browser gives another name a process of
 * its own, so a game that computes for seconds when it starts cannot freeze the page.
 */
export function twinOf(address: string): string | undefined {
  const twin = new URL(address);
  const other = { "127.0.0.1": "localhost", localhost: "127.0.0.1" }[twin.hostname];
  if (!other) {
    return undefined;
  }
  twin.hostname = other;
  return twin.href;
}

/** Where to look for the game, the best place first: apart from the page, whose address is given too. */
export function placesOf(game: string, page: string): string[] {
  const own = new URL(page).hostname;
  const both = [game, twinOf(game)].filter((place) => place !== undefined);
  return both.toSorted(
    (one, other) => Number(new URL(one).hostname === own) - Number(new URL(other).hostname === own),
  );
}

/** The address of the game, which also tells it who asks. Everything else in it stays. */
export function withTalk(game: string, page: string): string {
  const address = new URL(game);
  address.searchParams.append(talkWord, new URL("/in-game.ts", page).href);
  return address.href;
}
