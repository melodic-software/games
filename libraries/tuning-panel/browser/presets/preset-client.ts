import { word } from "../strings.ts";
import type { Preset, PresetStore } from "./preset-store.ts";

const longestName = 40;
const addressOf = (subject: string): string => `/presets/${encodeURIComponent(subject)}`;

async function reasonIn(response: Response): Promise<string> {
  const isPlain = response.headers.get("content-type")?.startsWith("text/plain");
  return isPlain ? response.text() : word("presets.cannotSave");
}

/** Keeps presets through the server of the page: GET and POST at /presets/ and the subject. */
export const savedPresets: PresetStore = {
  longestName,
  async list(subject) {
    const response = await fetch(addressOf(subject));
    if (!response.ok) {
      throw new Error(word("presets.notRead"));
    }
    return (await response.json()) as Preset[];
  },
  async save(subject, preset) {
    const response = await fetch(addressOf(subject), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(preset),
    });
    if (!response.ok) {
      throw new Error(await reasonIn(response));
    }
  },
};
