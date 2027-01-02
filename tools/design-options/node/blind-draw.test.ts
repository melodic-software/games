import assert from "node:assert/strict";
import fs, { mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import { openFingerprint } from "./blind-draw.ts";
import {
  plannedOption,
  plannedQuestion,
  plannedShow,
  planWith,
} from "./fixtures/prepared-round.ts";
import { showAddress } from "./plan-round.ts";

const folder = mkdtempSync(join(tmpdir(), "blind-draw-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const longestClockStep = 20;
const whole = { left: 0, top: 0, width: 1, height: 1 };
const files = ["one", "other"].map((name) => join(folder, name)) as [string, string];
const plan = planWith(
  plannedQuestion(
    files.map((_, index) =>
      plannedOption(`option-${index}`, {
        shows: [plannedShow("Drawn", { address: showAddress(index) })],
      }),
    ),
  ),
);
function putBoth(): void {
  for (const [index, file] of files.entries()) {
    writeFileSync(file, `content ${index}`);
  }
}

test("Another crop of a picture counted as the same picture.", async () => {
  putBoth();
  const shows = files.map((file) => ({ file, piece: whole }));
  const cropped = shows.with(0, { file: files[0], piece: { ...whole, width: 0.5 } });
  const before = await openFingerprint(plan, shows)();
  assert.equal(await openFingerprint(plan, structuredClone(shows))(), before);
  assert.notEqual(await openFingerprint(plan, cropped)(), before);
});

test("Each save read every file again, or missed one of equal size.", async (t) => {
  putBoth();
  const reading = mock.method(fs, "createReadStream");
  syncBuiltinESMExports();
  t.after(() => {
    reading.mock.restore();
    syncBuiltinESMExports();
  });
  const fingerprint = openFingerprint(
    plan,
    files.map((file) => ({ file, piece: whole })),
  );
  const readBy = async (): Promise<[string, number]> => {
    reading.mock.resetCalls();
    return [await fingerprint(), reading.mock.callCount()];
  };
  const [before, count] = await readBy();
  assert.equal(count, 2);
  assert.deepEqual(await readBy(), [before, 0], "nothing changed");

  const [one, other] = files;
  const aside = join(folder, "aside");
  renameSync(one, aside);
  renameSync(other, one);
  renameSync(aside, other);
  assert.notEqual((await readBy())[0], before, "swapped");

  putBoth();
  assert.equal((await readBy())[0], before, "as it was");
  utimesSync(one, 1, 1);
  await fingerprint();
  await new Promise((done) => setTimeout(done, longestClockStep));
  writeFileSync(one, "CONTENT 0");
  utimesSync(one, 1, 1);
  const [changed, again] = await readBy();
  assert.notEqual(changed, before, "written over, with the old date");
  assert.equal(again, 1, "only the changed file is read");
});
