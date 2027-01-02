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
import { withTwin } from "../../core/twin-host.ts";

type Plain<Message> = Omit<Message, "format" | "version">;
type WithVariant<Message> = Omit<Plain<Message>, "variant"> & { readonly variant: unknown };
export type ToGame = WithVariant<Begin> | WithVariant<Change> | Plain<Press> | Plain<Rest>;
export type FromGame =
  Plain<Loading> | Plain<Ready> | Plain<Shown> | Plain<Key> | Plain<Escape> | Plain<Failed>;

/** Where to look for a game or a page of somebody else, the best place first: apart from our page, whose address is given too. */
export function placesOf(address: string, page: string): string[] {
  const own = new URL(page).hostname;
  return withTwin(address).toSorted(
    (one, other) => Number(new URL(one).hostname === own) - Number(new URL(other).hostname === own),
  );
}

/** The address of the game, which also tells it who asks. Everything else in it stays. */
export function withTalk(game: string, page: string): string {
  const address = new URL(game);
  address.searchParams.append("look-round", new URL(inGameAddress, page).href);
  return address.href;
}
