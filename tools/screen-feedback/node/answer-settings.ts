import { NotSet, type OpenSettings } from "../core/open-settings.ts";
import { allowedBy, allRules, type SettingName } from "../core/settings.ts";
import type { Request } from "./requests.ts";
import { exitCodes, type Response, refusal } from "./responses.ts";

type AboutSettings = Extract<Request, { readonly word: "settings" | "set" }>;

export function answerSettings(
  settings: OpenSettings,
  request: AboutSettings,
  inUse: readonly SettingName[],
): Response {
  const offered = allRules.filter(([name]) => inUse.includes(name));
  const wanted = offered.filter(([name]) => (request.name ?? name) === name);
  const isAboutWindows = request.name?.split(".")[0] === "windows";
  if (request.name !== undefined && wanted.length === 0 && !isAboutWindows) {
    const names = [...offered.map(([name]) => name), "windows"].join(", ");
    return refusal(`There is no setting "${request.name}". There are: ${names}.`, ["settings"]);
  }
  if (request.word === "set") {
    try {
      settings.set(request.scope, request.name, request.value);
    } catch (error) {
      if (error instanceof NotSet) {
        return refusal(error.message, ["settings", request.name]);
      }
      throw error;
    }
  }
  const { now, from, windows } = settings.now();
  const mistakes = settings.mistakes();
  const isCovered = ([name]: (typeof wanted)[number]): boolean =>
    request.word === "set" && request.value !== undefined && from[name] !== request.scope;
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
      ...((request.name === undefined || isAboutWindows) && { windows }),
      ...(wanted.some(isCovered) && {
        note: "It is kept, but does not show here: the person has set something else, and that wins.",
      }),
      ...(mistakes.length > 0 && { mistakes }),
    },
  };
}
