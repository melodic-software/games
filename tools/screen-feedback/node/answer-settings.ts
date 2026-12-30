import { NotSet, type OpenSettings } from "../core/open-settings.ts";
import { allowedBy, allRules, type Given } from "../core/settings.ts";
import { exitCodes, type Request, type Response, refusal } from "./requests.ts";

type AboutSettings = Extract<Request, { word: "settings" | "set" }>;

/** What the commands say of the settings. A page may have asked for some itself. */
export function answerSettings(
  settings: OpenSettings,
  request: AboutSettings,
  page: Given = {},
): Response {
  const wanted = allRules.filter(([name]) => (request.name ?? name) === name);
  if (request.name !== undefined && wanted.length === 0) {
    const names = allRules.map(([name]) => name).join(", ");
    return refusal(`There is no setting "${request.name}". There are: ${names}.`, ["settings"]);
  }
  if (request.word === "set") {
    try {
      settings.set(request.in, request.name, request.value);
    } catch (error) {
      if (error instanceof NotSet) {
        return refusal(error.message, ["settings", request.name]);
      }
      throw error;
    }
  }
  const { now, from } = settings.with(page);
  const mistakes = settings.mistakesWith(page);
  const isCovered = ([name]: (typeof wanted)[number]): boolean =>
    request.word === "set" && request.value !== undefined && from[name] !== request.in;
  return {
    exitCode: exitCodes.done,
    answer: {
      settings: Object.fromEntries(
        wanted.map(([name, rule]) => [
          name,
          {
            now: now[name],
            from: from[name],
            default: rule.default,
            allowed: allowedBy(rule),
            about: rule.description,
          },
        ]),
      ),
      ...(wanted.some(isCovered) && {
        note: 'It is kept, but does not show here: "from" says who has set something else.',
      }),
      ...(mistakes.length > 0 && { mistakes }),
    },
  };
}
