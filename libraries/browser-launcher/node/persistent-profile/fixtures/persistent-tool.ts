import type { PersistentProfile } from "../../browser-adapter.ts";
import { persistentProfile } from "../../browsers/local-chromium.ts";
import { openPersistentWindow } from "../open-window.ts";

/** Nobody sees its windows: they are on a hidden desktop of Windows, or are drawn nowhere. */
export async function profileWithoutScreen(
  browser: string,
  parent: string,
): Promise<PersistentProfile> {
  if (browser !== "local-chromium") {
    const { forPerson } = await import(`../../browsers/${browser}.ts`);
    return forPerson.persistentProfile(parent, "ToolboxTest");
  }
  const profile = persistentProfile(parent);
  const forTests = ["--ozone-platform=headless", "--no-sandbox"];
  return {
    ...profile,
    holdWindow: ({ url, words }, cleanUp) =>
      profile.holdWindow({ url, words: [...words, ...forTests] }, cleanUp),
  };
}

if (import.meta.main) {
  const [browser = "", parent = ""] = process.argv.slice(2);
  const profile = await profileWithoutScreen(browser, parent);
  const window = await openPersistentWindow(profile, new AsyncDisposableStack());
  await window.contexts()[0]?.newPage();
  process.stdout.write("open");
}
