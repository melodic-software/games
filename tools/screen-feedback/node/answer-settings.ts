import { NotSet, type OpenSettings } from "../core/open-settings.ts";
import { allowedBy, allRules } from "../core/settings.ts";
import { exitCodes, type Request, type Response, refusal } from "./requests.ts";

type AboutSettings = Extract<Request, { word: "settings" | "set" }>;

export function answerSettings(settings: OpenSettings, request: AboutSettings): Response {
  const wanted = allRules.filter(([name]) => (request.name ?? name) === name);
  const isAbout = (name: string): boolean => (request.name?.split(".")[0] ?? name) === name;
  if (wanted.length === 0 && !(isAbout("windows") || isAbout("commentKinds"))) {
    const names = [...allRules.map(([name]) => name), "commentKinds", "windows"].join(", ");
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
  const { now, from, windows, commentKinds } = settings.now();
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
      ...(isAbout("commentKinds") && commentKinds && { commentKinds }),
      ...(isAbout("windows") && { windows }),
      ...(wanted.some(isCovered) && {
        note: "It is kept, but does not show here: the person has set something else, and that wins.",
      }),
      ...(mistakes.length > 0 && { mistakes }),
    },
  };
}
