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
} from "../../core/generated/design-round-message.ts";
import { inGameAddress } from "../../core/plan.ts";

type Plain<Message> = Omit<Message, "format" | "version">;
type WithVariant<Message> = Omit<Plain<Message>, "variant"> & { readonly variant: unknown };
export type ToGame = WithVariant<Begin> | WithVariant<Change> | Plain<Press> | Plain<Rest>;
export type FromGame =
  Plain<Loading> | Plain<Ready> | Plain<Shown> | Plain<Key> | Plain<Escape> | Plain<Failed>;

// Why: Alternate loopback host isolates game shader compilation into its own browser process so the review page stays responsive.
function twinOf(address: string): string | undefined {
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
  address.searchParams.append("look-round", new URL(inGameAddress, page).href);
  return address.href;
}
