import { nextOf } from "../../for-agent/hints.ts";
import { done, refusal } from "../../responses.ts";
import type { SliceCommand } from "../../slice-command.ts";

export interface ReloadRequest {
  readonly word: "reload";
}

const atOnce = "The page is loaded again as soon as the person writes nothing.";
const whenAsked = "The person is asked to load the page again.";

export const reloadCommand: SliceCommand<ReloadRequest> = {
  word: "reload",
  most: 0,
  help: `  screen-feedback reload
      The page has a newer version now: say it after each change, before you reply. The person is
      asked to load it, or it loads by itself (setting "reload"), but never while they write.
      Needless when the page takes your changes over by itself.`,
  parse: () => ({ word: "reload" }),
  async run(_, { agent, settings, urlNow, now, toolNow }) {
    if (urlNow() === undefined) {
      return refusal("No page is open, so the next one that you open is the newest.");
    }
    agent.tellNewVersion();
    const { isEditorOpen, tell } = await now();
    const note = settings.now().now.reload === "auto" ? atOnce : whenAsked;
    return done({ note, isEditorOpen, ...toolNow() }, ...nextOf(tell));
  },
};
