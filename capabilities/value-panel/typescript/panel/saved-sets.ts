import { word } from "../words/own.ts";
import type { SavedSet, SetStore } from "./preset-store.ts";

const longestName = 40;
const addressOf = (subject: string): string => `/sets/${encodeURIComponent(subject)}`;

async function reasonIn(response: Response): Promise<string> {
  const isPlain = response.headers.get("content-type")?.startsWith("text/plain");
  return isPlain ? response.text() : word("sets.cannotSave");
}

/** Keeps sets through the server of the page: GET and POST at /sets/ and the subject. */
export const savedSets: SetStore = {
  longestName,
  async list(subject) {
    const response = await fetch(addressOf(subject));
    if (!response.ok) {
      throw new Error(word("sets.notRead"));
    }
    return (await response.json()) as SavedSet[];
  },
  async save(subject, set) {
    const response = await fetch(addressOf(subject), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(set),
    });
    if (!response.ok) {
      throw new Error(await reasonIn(response));
    }
  },
};
