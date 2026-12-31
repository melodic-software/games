import { make, say } from "@melodic-software/design-system";

import { resolve } from "../core/settings.ts";
import { openHost } from "./desk/host.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import type { openHosted } from "./hosted.ts";
import type { Opening } from "./second-tap.ts";
import { isShortcut } from "./shortcut.ts";
import { localSettings } from "./storage/local-settings.ts";
import { doesAnyWait, placeOf } from "./storage/what-waits.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/private.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { readTag, type Tag } from "./tag.ts";

declare const TOOL: string;
type Tool = { readonly openHosted: typeof openHosted };

interface Asked {
  readonly isPointing?: boolean;
  readonly isAsked?: boolean;
  readonly opening?: Opening;
}

const look = {
  name: "launcher",
  parts: [],
  own: new URL("./launcher.css", import.meta.url),
} as const;

function launch(tag: Tag, address: string, wasPassword: WasPassword): void {
  const over = new AbortController();
  const { signal } = over;
  const door = openDoor();
  const host = openHost(look, signal, removed);
  const key = make(
    "button",
    { type: "button", onclick: () => void open({ opening: openingNow() }) },
    word("panel.title"),
  );
  const trouble = make("p", { role: "status" });
  host.root.append(make("div", { class: "launcher" }, trouble, key));
  buildWall({
    door,
    host: host.host,
    root: host.root,
    takesFirst: () => false,
    takesShortcut,
    takesKey: () => false,
    takesPointer: () => false,
    letsGo: () => false,
    signal,
  });
  let tries = 0;
  let isLoading = false;
  let wish: Asked = {};

  function takesShortcut(event: KeyboardEvent): boolean {
    if (!isShortcut(event, resolve(localSettings(tag.settings).read().given).now)) {
      return false;
    }
    event.preventDefault();
    void open({ isPointing: true });
    return true;
  }
  const openingNow = (): Opening => ({ at: performance.now(), key: key.getBoundingClientRect() });
  async function open(asked: Asked): Promise<void> {
    const isAsked = asked.isAsked !== false || wish.isAsked === true;
    wish = { ...wish, ...asked, isAsked };
    if (isLoading) {
      return;
    }
    isLoading = true;
    say(key, word("launcher.loading"));
    say(trouble, "");
    try {
      const again = tries > 0 ? `?${tries}` : "";
      tries += 1;
      const tool: Tool = await import(`${address}${again}`);
      key.blur();
      over.abort();
      const { isPointing = false, opening } = wish;
      tool.openHosted(tag, {
        isPointing,
        isAsked: wish.isAsked === true,
        address,
        wasPassword,
        shown: host.close,
        ...(opening && { opening }),
      });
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
    if (await doesAnyWait(placeOf(tag.intake)).catch(() => false)) {
      await open({ isAsked: false });
    }
  }
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", host.open, { once: true, signal });
  } else {
    host.open();
  }
  if (document.readyState === "complete") {
    void openIfAnyWaits();
  } else {
    addEventListener("load", () => void openIfAnyWaits(), { once: true, signal });
  }
}

const { currentScript: script, baseURI } = document;
if (script && window === top) {
  const here = new URL(script.getAttribute("src") ?? "", baseURI);
  launch(
    readTag({ ...script.dataset }),
    new URL(TOOL, here).href,
    watchPasswords(new AbortController().signal),
  );
}
