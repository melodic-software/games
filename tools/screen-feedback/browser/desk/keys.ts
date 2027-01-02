import { isMenuKey } from "@melodic-software/design-system";

import type { Values } from "../../core/settings.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { isShortcut } from "../shortcut.ts";
import type { Tool, View } from "../slice.ts";
import type { openHandles } from "../surface/handles.ts";
import type { openPointer } from "../surface/pointer.ts";
import type { openDesk } from "./desk.ts";

interface Given {
  readonly root: ShadowRoot;
  readonly desk: ReturnType<typeof openDesk> | undefined;
  readonly pointing: Pick<ReturnType<typeof openPointer>, "giveUp" | "noteKey" | "press">;
  readonly handles: Pick<ReturnType<typeof openHandles>, "noteKey">;
  readonly view: () => Pick<View, "tool"> | undefined;
  readonly settings: () => Values;
  readonly firstTool: () => Tool["name"] | undefined;
  readonly useTool: DocumentSession["useTool"];
  readonly letFocusGo: () => void;
}

export function openKeys(given: Given) {
  const { root, desk, pointing, handles, view, settings, firstTool, useTool, letFocusGo } = given;
  const isOn = (): boolean => view()?.tool !== undefined;

  function closeInnermost(): void {
    if (pointing.giveUp()) {
      return;
    }
    if (desk?.drafts.waitsFor()) {
      desk.stopWaiting();
    } else if (isOn() && !settings().toolLock) {
      useTool(undefined);
    } else if (desk?.drafts.now()) {
      desk.drafts.dismiss();
    } else {
      useTool(undefined);
    }
  }
  root.addEventListener("keydown", (event) => {
    const isOpen = isOn() || desk?.drafts.now() !== undefined;
    if ((event as KeyboardEvent).key === "Escape" && isOpen) {
      closeInnermost();
    }
  });

  return {
    takesFirst(event: KeyboardEvent): boolean {
      pointing.noteKey(event);
      return handles.noteKey(event);
    },
    takesShortcut(event: KeyboardEvent): boolean {
      if (!isShortcut(event, settings())) {
        return false;
      }
      event.preventDefault();
      if (!event.repeat) {
        if (!isOn()) {
          letFocusGo();
        }
        useTool(isOn() ? undefined : firstTool());
      }
      return true;
    },
    takesKey(event: KeyboardEvent): boolean {
      const { ctrlKey, metaKey, altKey, key } = event;
      if (isOn() ? desk?.undo.takes(event) : desk?.undo.takesAfterDeletion(event)) {
        return true;
      }
      const isForBrowser = key === "Tab" || (/^F\d+$/.test(key) && !isMenuKey(event));
      if (!isOn() || ctrlKey || metaKey || altKey || isForBrowser) {
        return false;
      }
      event.preventDefault();
      if (key === "Escape") {
        desk?.contextMenus.closes();
        closeInnermost();
      } else {
        pointing.press(event, desk?.drafts.waitsFor() === "area");
      }
      return true;
    },
  };
}
