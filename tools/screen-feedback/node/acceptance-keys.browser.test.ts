import assert from "node:assert/strict";
import { test } from "node:test";

import { drivenAt } from "./fixtures/acceptance.ts";

test("everything with the keyboard alone", { timeout: 600_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "keyboard", "/acceptance/plants");
  const { page, person, step, note, write } = run;
  const { keyboard } = page;
  const where = async (): Promise<string> => {
    const inTool = await person.focused();
    return (
      inTool ||
      (await page.evaluate(
        () => `the page: ${document.activeElement?.id || document.activeElement?.localName}`,
      ))
    );
  };
  async function tabTo(name: string, key = "Tab"): Promise<void> {
    const way: string[] = [];
    for (let presses = 0; presses < 45; presses += 1) {
      const now = await where();
      way.push(now.replaceAll("\n", " ").slice(0, 30));
      if (now.replaceAll(/\s/g, "").startsWith(name.replaceAll(/\s/g, ""))) {
        note(`${presses} x ${key} to "${name}": ${way.join(" > ")}`);
        return;
      }
      await keyboard.press(key);
    }
    throw new Error(`"${name}" was not reached: ${way.join(" > ")}`);
  }
  await step("start", () => person.sees("Offline"));
  await step("all stops of the page and the tool", async () => {
    const stops: string[] = [];
    for (let at = 0; at < 24; at += 1) {
      await keyboard.press("Tab");
      stops.push((await where()).replaceAll("\n", " ").slice(0, 30));
    }
    note(`Stops: ${stops.join(" > ")}`);
  });
  await step("shortcut chooses the first tool", async () => {
    await keyboard.press("Alt+Shift+KeyF");
    await person.mayMark();
  });
  await step("arrows move the cross", async () => {
    for (let at = 0; at < 14; at += 1) {
      await keyboard.press("ArrowUp");
    }
    for (let at = 0; at < 20; at += 1) {
      await keyboard.press("ArrowLeft");
    }
  });
  await step("Space marks", async () => {
    await keyboard.press("Space");
    await page.waitForTimeout(900);
    const isMarked = await run.has("Send now");
    note(`After Space once there is ${isMarked ? "a" : "no"} field`);
    await run.shot("after Space once");
    if (!isMarked) {
      await keyboard.press("Space");
    }
    await person.sees("Add");
    note(`After the mark the focus is at: ${await where()}`);
  });
  await step("two lines written", async () => {
    await write("First line");
    await keyboard.press("Shift+Enter");
    await write("Second line");
  });
  await step("Tab through the editor", async () => {
    const stops: string[] = [];
    for (let at = 0; at < 14; at += 1) {
      await keyboard.press("Tab");
      stops.push((await where()).replaceAll("\n", " ").slice(0, 30));
    }
    note(`Stops from the field: ${stops.join(" > ")}`);
  });
  await step("added with Enter on Add", async () => {
    await tabTo("Add↵");
    await keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    note(`After Add the focus is at: ${await where()}`);
  });
  await step("tools with arrows", async () => {
    await tabTo("Point");
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight"]) {
      await keyboard.press(key);
      note(`${key}: ${await where()}`);
    }
  });
  await step("rectangle with keys", async () => {
    await keyboard.press("Home");
    await keyboard.press("ArrowRight");
    await keyboard.press("Enter");
    await person.mayMark();
    await keyboard.press("Space");
    for (let at = 0; at < 8; at += 1) {
      await keyboard.press("ArrowRight");
      await keyboard.press("ArrowDown");
    }
  });
  await step("rectangle is done", async () => {
    await keyboard.press("Space");
    await person.sees("Add");
    await write("This part");
    await keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    note(`After Enter the focus is at: ${await where()}`);
  });
  await step("send all by key", async () => {
    await keyboard.press("Escape");
    await tabTo("Send all");
    await keyboard.press("Enter");
    await person.seesNoLonger("Draft");
    note(`After Send all the focus is at: ${await where()}`);
  });
  await step("a reply opened by key", async () => {
    await run.hears();
    await run.replies(["c1", "question", "Which line is meant?"]);
    await tabTo("1", "Shift+Tab");
    await keyboard.press("Enter");
    await person.sees("Which line is meant?");
    note(`In the conversation the focus is at: ${await where()}`);
  });
  await step("answered by key", async () => {
    await write("The first");
    await keyboard.press("Control+Enter");
    note(`After the answer the focus is at: ${await where()}`);
  });
  await step("Escape until nothing is open", async () => {
    for (let at = 0; at < 3; at += 1) {
      await keyboard.press("Escape");
      note(`Escape ${at + 1}: ${await where()}`);
    }
  });
  await step("place menu by key", async () => {
    await tabTo("Position", "Shift+Tab");
    await keyboard.press("Enter");
    note(`In the menu: ${await where()}`);
    await keyboard.press("ArrowDown");
  });
  await step("place chosen by key", async () => {
    await keyboard.press("Enter");
    note(`After the choice: ${await where()}`);
  });
  await step("settings by key", async () => {
    await tabTo("Settings", "Shift+Tab");
    await keyboard.press("Enter");
    const stops: string[] = [];
    for (let at = 0; at < 12; at += 1) {
      await keyboard.press("Tab");
      stops.push((await where()).replaceAll("\n", " ").slice(0, 30));
    }
    note(`Stops in the settings: ${stops.join(" > ")}`);
  });
  await step("settings closed by key", async () => {
    await keyboard.press("Escape");
    note(`After Escape: ${await where()}`);
  });
  await step("lists by key", async () => {
    await tabTo("Comments");
    await keyboard.press("ArrowRight");
    note(`Files: ${await where()}`);
  });
  await step("folded and unfolded by key", async () => {
    await tabTo("Collapse", "Shift+Tab");
    await keyboard.press("Enter");
    note(`After Collapse: ${await where()}`);
  });
  await step("unfolded", async () => {
    await keyboard.press("Enter");
    note(`After Expand: ${await where()}`);
  });
  assert.deepEqual(run.failed(), []);
});

for (const motion of ["reduce", "no-preference"] as const) {
  test(`motion, ${motion}`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `motion-${motion}`, "/acceptance/plants", {
      reducedMotion: motion,
    });
    const { person, press, step, note, write, hit, on } = run;
    await person.look((root) => {
      const seen = new Map<string, number>();
      Reflect.set(globalThis, "moved", seen);
      const noteAll = (): void => {
        for (const one of root.getAnimations()) {
          const { target } = one.effect as KeyframeEffect;
          const { duration, iterations } = one.effect?.getTiming() ?? {};
          const what =
            (one as CSSAnimation).animationName ??
            (one as CSSTransition).transitionProperty ??
            one.id;
          const key = `${what} on ${target?.localName}.${target?.className} ${duration} ms x ${iterations}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
        requestAnimationFrame(noteAll);
      };
      noteAll();
    });
    const moved = async (after: string): Promise<void> => {
      const all = await person.look(() => {
        const seen = Reflect.get(globalThis, "moved") as Map<string, number>;
        const told = [...seen.keys()];
        seen.clear();
        return told;
      });
      note(`MOTION after ${after}: ${all.join("; ") || "none"}`);
    };
    const acts: Readonly<Record<string, () => Promise<unknown>>> = {
      start: () => person.sees("Offline"),
      settings: () => press("Settings"),
      "settings closed": () => press("Settings"),
      mark: async () => {
        await press("Point");
        await person.mayMark();
        await hit(await on("#new"));
        await person.sees("Add");
      },
      send: async () => {
        await write("Wider");
        await press("Send now");
      },
      working: async () => {
        await run.hears();
        await run.ask({ word: "progress", text: "Measuring" } as never);
        await run.replies(["c1", "in-progress", "On it"]);
      },
      "show the place": () => press("Show the place"),
      files: () => press("Files"),
      fold: () => press("Collapse"),
      unfold: () => press("Expand"),
      "other side": async () => {
        await press("Position");
        await press("Left side");
      },
    };
    for (const [name, act] of Object.entries(acts)) {
      await step(name, act);
      await moved(name);
    }
    assert.deepEqual(run.failed(), []);
  });
}
