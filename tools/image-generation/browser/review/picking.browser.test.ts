import assert from "node:assert/strict";
import test from "node:test";

import { onScreen } from "@melodic-software/design-system/on-screen.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);

test("disposing the picker releases its observers and pending save", inBrowser, async (t) => {
  const page = await openPage(t, { width: 800, height: 600, page: "/" });
  const [before, after] = await page.evaluate(async () => {
    const { openScreen, keepDrafts } = await import(
      `${location.origin}/@id/@melodic-software/design-system`
    );
    const { picking }: typeof import("./picking.ts") = await import(
      `${location.origin}/picking.ts`
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const watching = new Set<ResizeObserver>();
    window.ResizeObserver = class extends ResizeObserver {
      override observe(target: Element) {
        watching.add(this);
        super.observe(target);
      }
      override disconnect() {
        watching.delete(this);
        super.disconnect();
      }
    };
    const timers = new Set<number>();
    const { setTimeout, clearTimeout } = window;
    Object.assign(window, {
      setTimeout(run: TimerHandler, wait: number) {
        const timer = setTimeout(run, wait);
        timers.add(timer);
        return timer;
      },
      clearTimeout(timer: number) {
        timers.delete(timer);
        clearTimeout(timer);
      },
    });
    const subject = { subject: "Orchard", number: 1, kind: "place", kindInWords: "Place" };
    const pictures = [{ mark: "one", shape: 1, note: "", verdict: "best" }] as const;
    const picker = picking({
      screen,
      drafts: { ...keepDrafts("test"), draftOf: () => "unsaved" },
      rounds: [{ ...subject, name: "orchard", words: "", missing: 0, remark: "", pictures }],
      lensesFor: async () => [],
      showNames: async () => undefined,
    });
    const state = () => ({
      watching: watching.size,
      pending: timers.size,
      blocked: !dispatchEvent(new Event("beforeunload", { cancelable: true })),
    });
    const live = state();
    picker.dispose();
    return [live, state()] as const;
  });
  assert.ok(before.watching > 0 && before.pending > 0 && before.blocked);
  assert.deepEqual(after, { watching: 0, pending: 0, blocked: false });
});
