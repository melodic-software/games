import { make, say } from "@melodic-software/design-system";

import { gap } from "../core/docking.ts";
import { freeCorner } from "../core/free-corner.ts";
import { resolve } from "../core/settings.ts";
import type { Box } from "../core/shapes.ts";
import type { Adapter, ObjectHere } from "./adapter.ts";
import { handedOver } from "./adapters/handed-over.ts";
import { openHost } from "./desk/host.ts";
import { buildWall, isStanding, openDoor } from "./desk/wall.ts";
import type { openHosted } from "./hosted.ts";
import type { Opening } from "./second-tap.ts";
import { isShortcut } from "./shortcut.ts";
import { localSettings } from "./storage/local-settings.ts";
import { doesAnyWait, storageNameOf } from "./storage/what-waits.ts";
import { word } from "./strings.ts";
import type { WasPassword } from "./surface/private.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { readTag, type Tag } from "./tag.ts";
import { tellFrames, unlessToolAround } from "./tool-around.ts";

declare const TOOL: string;
type Tool = { readonly openHosted: typeof openHosted };

interface Asked {
  readonly isPointing?: boolean;
  readonly isAsked?: boolean;
  readonly isExpanded?: boolean;
  readonly opening?: Opening;
  readonly startsOn?: ObjectHere;
}

const look = {
  name: "launcher",
  parts: [],
  own: new URL("./launcher.css", import.meta.url),
} as const;

function launch(tag: Tag, url: string, wasPassword: WasPassword): void {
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
  const around = make("div", { class: "launcher" }, trouble, key);
  let clear: Box | undefined;
  let hasEntered = false;
  const adaptersNow = handedOver({
    added: (adapter) => hasEntered && connect(adapter),
    removed: () => undefined,
  });
  host.root.append(around);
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
  function stand(): void {
    const { innerWidth: width, innerHeight: height } = globalThis;
    const size = { width: key.offsetWidth + gap, height: key.offsetHeight + gap };
    const start = host.host.matches(":dir(rtl)") ? "bottom-left" : "bottom-right";
    around.dataset.corner = freeCorner(start, clear, { size, room: { width, height } });
  }
  function connect(adapter: Adapter): void {
    try {
      adapter.onReady?.({
        open: () => void open({ isExpanded: true }),
        close: () => undefined,
        keepClear(box) {
          clear = box;
          stand();
        },
        startComment: (on) => void open({ startsOn: on }),
      });
    } catch (error) {
      reportError(error);
    }
  }
  let tries = 0;
  let isLoading = false;
  let wish: Asked = {};

  function takesShortcut(event: KeyboardEvent): boolean {
    if (!isShortcut(event, resolve(localSettings(tag.settings).read()).now)) {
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
      const tool: Tool = await import(`${url}${again}`);
      key.blur();
      over.abort();
      const { isPointing = false, isExpanded = false, opening, startsOn } = wish;
      tool.openHosted(tag, {
        isPointing,
        isExpanded,
        isAsked: wish.isAsked === true,
        url,
        wasPassword,
        shown: host.close,
        ...(opening && { opening }),
        ...(startsOn && { startsOn }),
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
      launch(tag, url, wasPassword);
    }
  }
  function enter(): void {
    host.open();
    stand();
    hasEntered = true;
    for (const adapter of adaptersNow()) {
      connect(adapter);
    }
  }
  async function openIfAnyWaits(): Promise<void> {
    const hasFiles = Object.keys(tag.files).length > 0;
    const hasReplies = tag.replies !== undefined;
    const waiting = doesAnyWait(storageNameOf(tag.intake), hasReplies);
    if (hasFiles || (await waiting.catch(() => false))) {
      await open({ isAsked: false });
    }
  }
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", enter, { once: true, signal });
  } else {
    enter();
  }
  if (document.readyState === "complete") {
    void openIfAnyWaits();
  } else {
    addEventListener("load", () => void openIfAnyWaits(), { once: true, signal });
  }
}

const { currentScript: script, baseURI } = document;
if (script) {
  const here = new URL(script.getAttribute("src") ?? "", baseURI);
  const tag = { ...script.dataset };
  const wasPassword = watchPasswords(new AbortController().signal);
  unlessToolAround(() => {
    tellFrames();
    launch(readTag(tag), new URL(TOOL, here).href, wasPassword);
  });
}
