import { NotSet, type OpenSettings } from "../core/open-settings.ts";
import { allowedBy, allRules } from "../core/settings.ts";
import { exitCodes, type Request, type Response, refusal } from "./requests.ts";

type AboutSettings = Extract<Request, { word: "settings" | "set" }>;

export function answerSettings(settings: OpenSettings, request: AboutSettings): Response {
  const wanted = allRules.filter(([name]) => (request.name ?? name) === name);
  const isAboutWindows = request.name?.split(".")[0] === "windows";
  if (request.name !== undefined && wanted.length === 0 && !isAboutWindows) {
    const names = [...allRules.map(([name]) => name), "windows"].join(", ");
    return refusal(`There is no setting "${request.name}". There are: ${names}.`, ["settings"]);
  }
  const notes: string[] = [];
  if (request.word === "set") {
    try {
      const kept = settings.set(request.scope, request.name, request.value);
      if (kept !== undefined) {
        notes.push(`What was changed on the theme before is kept as the theme "${kept}".`);
      }
    } catch (error) {
      if (error instanceof NotSet) {
        return refusal(error.message, ["settings", request.name]);
      }
      throw error;
    }
  }
  const { now, from, themes, windows } = settings.now();
  const mistakes = settings.mistakes();
  const isCovered = ([name]: (typeof wanted)[number]): boolean =>
    request.word === "set" && request.value !== undefined && from[name] !== request.scope;
  if (wanted.some(isCovered)) {
    notes.push(
      "It is kept, but does not show here: the person has set something else, and that wins.",
    );
  }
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
            allowed: allowedBy(rule, themes),
            about: rule.description,
          },
        ]),
      ),
      ...((request.name === undefined || isAboutWindows) && { windows }),
      ...(notes.length > 0 && { note: notes.join(" ") }),
      ...(mistakes.length > 0 && { mistakes }),
    },
  };
}
