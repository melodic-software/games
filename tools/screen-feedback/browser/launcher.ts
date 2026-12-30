import { make, say } from "@melodic-software/design-system";

import { resolve } from "../core/settings.ts";
import { openHost } from "./desk/host.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import type { openHosted } from "./hosted.ts";
import { isShortcut } from "./shortcut.ts";
import { localSettings } from "./storage/local-settings.ts";
import { doesAnyWait, placeOf } from "./storage/what-waits.ts";
import { word } from "./strings.ts";
import { type WasPassword, watchPasswords } from "./surface/shown-passwords.ts";
import { readTag, type Tag } from "./tag.ts";

declare const TOOL: string;
type Tool = { readonly openHosted: typeof openHosted };

const look = {
  name: "launcher",
  parts: [],
  own: new URL("./launcher.css", import.meta.url),
} as const;

function launch(tag: Tag, address: string, wasPassword: WasPassword): void {
  const over = new AbortController();
  const { signal } = over;
  // Why: the tool comes later than the listeners of the page, and has to hear the keys before them.
  const door = openDoor();
  const host = openHost(look, signal, removed);
  const key = make("button", { type: "button", onclick: () => void open() }, word("panel.title"));
  const trouble = make("p", { role: "status" });
  host.root.append(make("div", { class: "launcher" }, trouble, key));
  buildWall({
    door,
    host: host.host,
    root: host.root,
    takesShortcut,
    takesKey: () => false,
    takesPointer: () => false,
    letsGo: () => false,
    signal,
  });
  let tries = 0;
  let isLoading = false;

  function takesShortcut(event: KeyboardEvent): boolean {
    if (!isShortcut(event, resolve(localSettings(tag.settings).read().given).now)) {
      return false;
    }
    event.preventDefault();
    void open({ isPointing: true });
    return true;
  }
  async function open({ isPointing = false, isAsked = true } = {}): Promise<void> {
    if (isLoading) {
      return;
    }
    isLoading = true;
    say(key, word("launcher.loading"));
    say(trouble, "");
    try {
      // Why: browsers of 2024 remember that an address did not load.
      const again = tries > 0 ? `?${tries}` : "";
      tries += 1;
      const tool: Tool = await import(`${address}${again}`);
      leave();
      tool.openHosted(tag, { isPointing, isAsked, address, wasPassword });
    } catch (error) {
      reportError(error);
      isLoading = false;
      say(key, word("launcher.again"));
      say(trouble, word("launcher.failed"));
    }
  }
  function leave(): void {
    over.abort();
    host.close();
  }
  function removed(): void {
    if (isStanding(door)) {
      host.raise();
    } else {
      leave();
      launch(tag, address, wasPassword);
    }
  }
  async function openIfAnyWaits(): Promise<void> {
    // Why: a browser that refuses all storage has nothing that waits.
    if (await doesAnyWait(placeOf(tag.intake)).catch(() => false)) {
      await open({ isAsked: false });
    }
  }
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", host.open, { once: true, signal });
  } else {
    host.open();
  }
  // Why: the page comes first.
  if (document.readyState === "complete") {
    void openIfAnyWaits();
  } else {
    addEventListener("load", () => void openIfAnyWaits(), { once: true, signal });
  }
}

const { currentScript: script, baseURI } = document;
// Why: a page in a frame is marked from outside, and a tool in it would have no panel.
if (script && window === top) {
  const here = new URL(script.getAttribute("src") ?? "", baseURI);
  launch(readTag({ ...script.dataset }), new URL(TOOL, here).href, watchPasswords());
}
