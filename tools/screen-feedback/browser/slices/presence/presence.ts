import { make, say } from "@melodic-software/design-system";

import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

/** Tells the person whether somebody hears what they send. */
export const presence: PanelSlice = () => {
  const node = make("p", { class: "presence", role: "status" });
  return {
    node,
    place: "header",
    show({ presence: now, isLost }) {
      node.toggleAttribute("data-listening", now.isListening && !isLost);
      if (isLost) {
        say(node, word("presence.lost"));
      } else if (now.isListening) {
        say(node, word("presence.listening"));
      } else if (now.lastHeard) {
        say(
          node,
          word("presence.last", {
            time: clock.format(new Date(now.lastHeard)),
          }),
        );
      } else {
        say(node, word("presence.never"));
      }
    },
  };
};
