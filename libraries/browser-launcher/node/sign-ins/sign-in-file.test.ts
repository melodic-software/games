import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import type { Scope } from "./entries.ts";
import { asideFrom, codeOf, openSignInFile, signInFilePath } from "./sign-in-file.ts";

const scratch = mkdtempSync(join(tmpdir(), "sign-in-file-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const newPath = (): string => join(mkdtempSync(join(scratch, "state-")), "toolbox", "file.sqlite");
const modeBits = 0o777;
const scope: Scope = "local https://a.test";

test("only the person can read the file", { skip: process.platform === "win32" }, () => {
  const path = newPath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
  writeFileSync(path, "", { mode: 0o644 });
  openSignInFile(path, assert.fail).save([{ scope, name: "a", value: "1" }]);
  assert.equal(statSync(dirname(path)).mode & modeBits, 0o700);
  for (const name of readdirSync(dirname(path))) {
    assert.equal(statSync(join(dirname(path), name)).mode & modeBits, 0o600, name);
  }
});

test("the file lies in the state folder of the person, whatever folder this is", () => {
  const fallback = /[\\/]\.local[\\/]state[\\/]toolbox[\\/]sign-ins\.sqlite$/;
  assert.match(signInFilePath({}), fallback);
  assert.match(signInFilePath({ XDG_STATE_HOME: "here" }), fallback);
  assert.equal(
    signInFilePath({ XDG_STATE_HOME: scratch }),
    join(scratch, "toolbox", "sign-ins.sqlite"),
  );
});

test("no file is made in a repository", () => {
  const repository = mkdtempSync(join(scratch, "repository-"));
  mkdirSync(join(repository, ".git"));
  const path = join(repository, "state", "toolbox", "file.sqlite");
  assert.throws(
    () => openSignInFile(path, assert.fail),
    (error) => codeOf(error).endsWith("is a repository"),
  );
  assert.ok(!existsSync(join(repository, "state")));
});

test("a broken file is put aside and reported without its contents", () => {
  const breakings: ((path: string) => void)[] = [
    (path) => writeFileSync(path, "my-secret ".repeat(1000)),
    (path) => truncateSync(path, Math.floor(statSync(path).size / 2)),
  ];
  for (const breakIt of breakings) {
    const path = newPath();
    const whole = openSignInFile(path, assert.fail);
    whole.save(
      Array.from({ length: 500 }, (_, index) => ({
        scope,
        name: `${index}`,
        value: "my-secret".repeat(20),
      })),
    );
    whole.close();
    breakIt(path);
    const told: string[] = [];
    const file = openSignInFile(path, (problem) => told.push(problem));
    assert.equal(told.length, 1);
    assert.doesNotMatch(told.join(), /my-secret/);
    assert.ok(existsSync(asideFrom(path)));
    file.save([{ scope, name: "a", value: "1" }]);
    assert.equal(file.read(scope).get("a")?.value, "1");
    file.close();
  }
});

test("removing and adding count, and changing needs the last state", () => {
  const path = newPath();
  const [one, other] = [openSignInFile(path, assert.fail), openSignInFile(path, assert.fail)];
  const stamp = one.save([
    { scope, name: "token", value: "first" },
    { scope, name: "theme", value: "dark" },
  ]);
  assert.ok(other.isChangedByOthers());
  assert.ok(!other.isChangedByOthers());

  one.save([{ scope, name: "token" }]);
  other.save([{ scope, name: "token", value: "older", stamp }]);
  assert.equal(other.read(scope).get("token"), undefined);

  other.save([{ scope, name: "theme", value: "light", stamp }]);
  one.save([{ scope, name: "theme", value: "older", stamp }]);
  assert.equal(one.read(scope).get("theme")?.value, "light");

  one.save([{ scope, name: "theme" }]);
  other.save([{ scope, name: "token", value: "signed in again" }]);
  assert.deepEqual(
    [...one.read(scope).values()].map(({ value }) => value),
    ["signed in again"],
  );
  one.close();
  other.close();
});

test("programs that write at once lose nothing, also when one is killed", async () => {
  const path = newPath();
  const [writers, entries] = [6, 60];
  const program = `import { openSignInFile } from ${JSON.stringify(import.meta.resolve("./sign-in-file.ts"))};
const [, path, name, entries] = process.argv;
const file = openSignInFile(path, (problem) => { throw new Error(problem); });
for (let index = 0; name === "killed" || index < Number(entries); index += 1) {
  file.save([{ scope: "local https://" + name + ".test", name: String(index), value: "x".repeat(5000) }]);
  if (index === 5) process.stdout.write("writing");
}`;
  const start = (name: string) =>
    spawn(process.execPath, ["--input-type=module", "--eval", program, path, name, `${entries}`], {
      stdio: ["ignore", "pipe", "inherit"],
    });
  const killed = start("killed");
  const others = Array.from({ length: writers }, (_, index) => once(start(`w${index}`), "close"));
  await once(killed.stdout, "data");
  killed.kill("SIGKILL");
  const codes = (await Promise.all(others)).map(([code]) => code);
  assert.deepEqual(codes, Array(writers).fill(0));
  const file = openSignInFile(path, assert.fail);
  for (let index = 0; index < writers; index += 1) {
    assert.equal(file.read(`local https://w${index}.test`).size, entries);
  }
  file.close();
});

test("a site is forgotten with all names below it, or everything is, and nothing stays in the file", () => {
  const path = newPath();
  const file = openSignInFile(path, assert.fail);
  const cookieOn = (domain: string) => ({
    scope: "cookies" as const,
    name: JSON.stringify([domain, "/", "session", null, null]),
    value: `secret of ${domain}`,
  });
  const inStorage = (site: string) => ({
    scope: `local ${site}` as const,
    name: "token",
    value: `secret of ${site}`,
  });
  file.save([
    ...["a.test", ".a.test", "sub.a.test", "nota.test"].map(cookieOn),
    ...["https://a.test", "https://sub.a.test:8443", "https://b.test"].map(inStorage),
  ]);
  file.forget("sub.a.test");
  const left = (): string[] =>
    file
      .places()
      .map((place) => file.readOne(place)?.value ?? "")
      .sort();
  assert.deepEqual(left(), ["secret of https://b.test", "secret of nota.test"]);
  assert.doesNotMatch(readFileSync(path, "latin1"), /secret of (?:https:\/\/)?(?:sub)?\.?a\.test/);
  file.forget();
  assert.deepEqual(left(), []);
  assert.doesNotMatch(readFileSync(path, "latin1"), /secret/);
  file.close();
});
