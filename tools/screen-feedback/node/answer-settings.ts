import { nameOfKinds } from "../core/comment-kinds.ts";
import { NotSet, type OpenSettings } from "../core/open-settings.ts";
import { allowedBy, allRules, type SettingName } from "../core/settings.ts";
import type { Request } from "./requests.ts";
import { exitCodes, type Response, refusal } from "./responses.ts";

type AboutSettings = Extract<Request, { readonly word: "settings" | "set" }>;

const isAbout = ({ name }: AboutSettings, what: string): boolean =>
  (name?.split(".")[0] ?? what) === what;

export function answerSettings(
  settings: OpenSettings,
  request: AboutSettings,
  inUse: readonly SettingName[],
): Response {
  const offered = allRules.filter(([name]) => inUse.includes(name));
  const wanted = offered.filter(([name]) => (request.name ?? name) === name);
  const isOfItsOwnKind = [nameOfKinds, "windows"].some((name) => isAbout(request, name));
  if (wanted.length === 0 && !isOfItsOwnKind) {
    const names = [...offered.map(([name]) => name), nameOfKinds, "windows"].join(", ");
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
  const { now, from, themes, windows, commentKinds } = settings.now();
  const mistakes = settings.mistakes();
  const isCovered = ([name]: (typeof wanted)[number]): boolean =>
    request.word === "set" && request.value !== undefined && from[name] !== request.scope;
  if (wanted.some(isCovered)) {
    notes.push(
      "It is kept, but does not show here: the person has set something else, and that overrides it.",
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
            description: rule.description,
          },
        ]),
      ),
      ...(isAbout(request, nameOfKinds) && commentKinds && { commentKinds }),
      ...(isAbout(request, "windows") && { windows }),
      ...(notes.length > 0 && { note: notes.join(" ") }),
      ...(mistakes.length > 0 && { mistakes }),
    },
  };
}
