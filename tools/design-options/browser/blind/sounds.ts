import type { PlannedShow } from "../../core/plan.ts";
import { openPlayer } from "../media/media-player.ts";

/** Sounds that are played where a picture would be, one at a time. */
export function openSounds(place: HTMLElement) {
  let players: ReturnType<typeof openPlayer>[] = [];

  place.addEventListener(
    "play",
    ({ target }) => {
      for (const other of place.querySelectorAll("audio")) {
        if (other !== target) {
          other.pause();
        }
      }
    },
    { capture: true },
  );
  return {
    playerFor(sound: PlannedShow): HTMLElement {
      const player = openPlayer({ clicked: () => undefined });
      players.push(player);
      player.show(sound);
      return player.node;
    },
    silence(): void {
      for (const player of players) {
        player.silence();
      }
    },
    dispose(): void {
      for (const player of players) {
        player.dispose();
      }
      players = [];
    },
  };
}
