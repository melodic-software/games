import assert from "node:assert/strict";
import { cpSync, lstatSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { whatIsPersonal } from "./checks/publishing.ts";
import { generate } from "./generate.ts";
import { list } from "./open-projects/known-violations.ts";
import { house, listFiles, readText } from "./repository.ts";
import { askGit, run } from "./run.ts";
import {
  addLibraryWithPicture,
  addTool,
  addWholeTool,
  change,
  commit,
  merge,
  put,
  tryChecks,
} from "./try-checks.ts";

const picture = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const { accepts, refuses, good, workshop, elsewhere, inspectAfter } = tryChecks((root) => {
  addLibraryWithPicture(root, "kites");
  addTool(root, "counting");
});

accepts("a repository with two libraries, one of them with a picture, is good", () => {});

refuses("a new top folder", /helpers\/ is not a folder this repository knows/, (root) =>
  put(root, "helpers/a.ts", ""),
);
refuses("a README between libraries", /libraries\/README\.md belongs to no folder/, (root) =>
  put(root, "libraries/README.md", "# Libraries\n"),
);
refuses("a tool with a name that hides two jobs", /"utils" in its name/, (root) =>
  put(root, "libraries/counting/core/utils.ts", ""),
);
refuses("private notes at the top", /brief\.txt lies loose at the top/, (root) =>
  put(root, "brief.txt", "Call Ada"),
);
accepts("the files that every repository has at its top", (root) => {
  put(root, "LICENSE", "All of it\n");
  put(root, "SECURITY.md", "# Security\n");
  put(root, "biome.json", {});
});
refuses("two names that differ only in capitals", /only in capital letters/, (root) => {
  put(root, "libraries/kites/browser/Wind.ts", "");
  put(root, "libraries/kites/browser/wind.ts", "");
});
refuses("a link to somewhere else", /is a link or another repository/, (root) =>
  symlinkSync("../lamps", join(root, "libraries/kites/browser/lamps")),
);
refuses("a broken module.json", /libraries\/kites\/module\.json is not valid JSON/, (root) =>
  put(root, "libraries/kites/module.json", "{"),
);
refuses(
  "a module.json that forgets something",
  /needs "useWhen"\. When somebody should reach for it/,
  (root) => merge(root, "libraries/kites/module.json", { useWhen: undefined }),
);
refuses("a misspelled field", /has a field nobody reads: "useWen"/, (root) =>
  merge(root, "libraries/kites/module.json", { useWen: ["You fly"] }),
);
refuses(
  "a library that imports another library by path",
  /reaches outside its own folder: \.\.\/\.\.\/lamps/,
  (root) => put(root, "libraries/kites/browser/wind.ts", 'import "../../lamps/play.ts";'),
);
refuses(
  "a library that imports another library without asking for it",
  /uses @melodic-software\/counting, which its package\.json does not ask for/,
  (root) => put(root, "libraries/kites/browser/wind.ts", 'import "@melodic-software/counting";'),
);
refuses(
  "a library that reaches into another",
  /Ask for the tool by its name in package\.json, such as "@melodic-software\/counting"/,
  (root) => put(root, "libraries/kites/browser/wind.ts", 'import "../../counting/core/index.ts";'),
);
refuses(
  "a library that uses a package only its neighbor asked for",
  /wind\.ts:1 uses nanoid, which its package\.json does not ask for/,
  (root) => put(root, "libraries/kites/browser/wind.ts", 'import { nanoid } from "nanoid";\n'),
);
refuses("a library that was never installed", /does not match package-lock\.json/, (root) =>
  merge(root, "libraries/kites/package.json", {
    devDependencies: { vite: "9.9.9" },
  }),
);
refuses(
  "two packages with one name",
  /has the name @melodic-software\/counting, and so has/,
  (root) =>
    merge(root, "libraries/kites/package.json", {
      name: "@melodic-software/counting",
    }),
);
refuses("a program that runs on every install", /runs a program on the computer of/, (root) =>
  merge(root, "libraries/kites/package.json", {
    scripts: { postinstall: "node wind.ts" },
  }),
);
accepts("a library that asks for another by name", (root) => {
  merge(root, "libraries/kites/package.json", {
    dependencies: { "@melodic-software/counting": "*" },
  });
  put(
    root,
    "libraries/kites/browser/wind.ts",
    'import { next } from "@melodic-software/counting";\n',
  );
});

const tool = "libraries/counting";
refuses("a tool with a piece nobody tests", /csharp is not named in .*module\.json/, (root) =>
  put(root, `${tool}/csharp/Count.cs`, "class Count {}"),
);
refuses("a tool that names a piece it lost", /names a piece that is not here: "shaders"/, (root) =>
  merge(root, `${tool}/module.json`, {
    pieces: { shaders: { notTested: "None" } },
  }),
);
accepts("a tool in a language nobody thought of", (root) => {
  merge(root, `${tool}/module.json`, {
    pieces: {
      typescript: { test: ["node", "--test"] },
      csharp: { test: ["dotnet", "test"] },
    },
  });
  put(root, `${tool}/csharp/CountTest.cs`, '// Reads "../schemas/count.example.json"\n');
});
refuses("a tool that forgets its examples", /never reads the examples in/, (root) =>
  rmSync(join(root, `${tool}/core/count.test.ts`)),
);
refuses(
  "an example that breaks its own format",
  /count\.example\.json It needs "count"\. Follow libraries\/counting\/schemas\/count\.schema\.json$/,
  (root) => put(root, `${tool}/schemas/count.example.json`, {}),
);
accepts("the examples of a format in a folder of their own", (root) => {
  rmSync(join(root, `${tool}/schemas/count.example.json`));
  put(root, `${tool}/schemas/examples/count.example.json`, { count: 3 });
  put(root, `${tool}/schemas/examples/count.most.example.json`, { count: 9 });
});
refuses(
  "an example in a folder of its own that breaks its format",
  /examples\/count\.most\.example\.json It needs "count"/,
  (root) => put(root, `${tool}/schemas/examples/count.most.example.json`, {}),
);
refuses(
  "an example with a value that its format does not list",
  /count\.example\.json "size" must be one of: small, large/,
  (root) => {
    merge(root, `${tool}/schemas/count.schema.json`, {
      properties: { size: { enum: ["small", "large"] } },
    });
    merge(root, `${tool}/schemas/count.example.json`, { size: "huge" });
  },
);

refuses("a format without an example", /has no example/, (root) =>
  rmSync(join(root, `${tool}/schemas/count.example.json`)),
);
refuses(
  "tools that need each other",
  /needs itself: libraries\/counting -> libraries\/timing -> libraries\/counting/,
  (root) => {
    addTool(root, "timing");
    merge(root, "libraries/timing/package.json", {
      dependencies: { "@melodic-software/counting": "*" },
    });
    merge(root, `${tool}/package.json`, {
      dependencies: { "@melodic-software/timing": "*" },
    });
  },
);

refuses(
  "a format that is not named for its file",
  /count\.schema\.json calls its format "tally", but the file is named for "count"/,
  (root) =>
    merge(root, `${tool}/schemas/count.schema.json`, {
      properties: { format: { const: "tally" } },
    }),
);
refuses(
  "one format among several that is not named for its file",
  /calls its format "tally", but the file is named for "count"/,
  (root) =>
    merge(root, `${tool}/schemas/count.schema.json`, {
      oneOf: [{ properties: { format: { enum: ["count", "tally"] } } }],
    }),
);
accepts("an older version of a format, and a part with a format of its own", (root) => {
  put(root, `${tool}/schemas/count-v1.schema.json`, {
    properties: {
      format: { const: "count" },
      picture: { properties: { format: { enum: ["png"] } } },
    },
  });
  put(root, `${tool}/schemas/count-v1.example.json`, {});
});

const usesType = (root: string): void => {
  put(root, `${tool}/schemas/count.schema.json`, {
    title: "Count",
    type: "object",
    required: ["count"],
    properties: {
      count: { type: "number", description: "How many there are." },
    },
  });
  put(
    root,
    `${tool}/core/index.ts`,
    'import type { Count } from "./generated/count.ts";\n\nexport const next = ({ count }: Count): number => count + 1;\n',
  );
};
const madeType = `${tool}/core/generated/count.ts`;
test("a type is made from the format that a tool imports it from", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    await generate(root);
    assert.match(readText(root, madeType), /How many there are\.[\s\S]*count: number;/);
  });
});
test("a type that is out of date is refused", async () => {
  const problems = await inspectAfter(async (root) => {
    usesType(root);
    await generate(root);
    change(root, madeType, (text) => `${text}\n// Mine\n`);
  });
  assert.match(problems, /count\.ts does not match what it is made from/);
});
test("a type is made for a folder that others take it from", async () => {
  await inspectAfter(async (root) => {
    const folder = addWholeTool(root, "flags");
    await generate(root);
    assert.match(
      readText(root, `${folder}/core/generated/wave.ts`),
      /^export interface Wave [\s\S]*height: number;/m,
    );
  });
});
test("the helper types of a format are exported only when somebody imports them", async () => {
  await inspectAfter(async (root) => {
    usesType(root);
    put(root, `${tool}/schemas/count.schema.json`, {
      title: "Count",
      type: "object",
      required: ["count"],
      properties: {
        count: { $ref: "#/$defs/amount" },
        last: { $ref: "#/$defs/moment" },
      },
      $defs: { amount: { type: "number" }, moment: { type: "string" } },
    });
    put(
      root,
      `${tool}/core/last.ts`,
      'import { type Count as Counted, type Moment } from "./generated/count.ts";\n\nexport const last = (counted: Counted): Moment | undefined => counted.last;\n',
    );
    await generate(root);
    const made = readText(root, madeType);
    assert.match(made, /^export interface Count /m);
    assert.match(made, /^export type Moment /m);
    assert.match(made, /^type Amount /m);
  });
});
accepts("a tool with a type made from its format", usesType);
refuses("a type that was never made", /generated\/count\.ts does not match what it is/, usesType);
refuses(
  "a type that is older than its format",
  /generated\/count\.ts does not match/,
  async (root) => {
    usesType(root);
    await generate(root);
    change(root, `${tool}/schemas/count.schema.json`, (text) => text.replace("many", "few"));
  },
);
refuses(
  "a type that nobody imports any more",
  /generated\/count\.ts is made from/,
  async (root) => {
    usesType(root);
    await generate(root);
    put(root, `${tool}/core/index.ts`, "export const next = 1;\n");
  },
);

const light = "libraries/kites/browser/art/light.svg";
const recordLicense = "SPDX-License-Identifier: MIT";
const notLicensed = "SPDX-License-Identifier: LicenseRef-Not-Chosen";
const editRecord =
  (...edits: [from: string | RegExp, to: string][]) =>
  (root: string): void =>
    change(root, `${light}.license`, (text) =>
      edits.reduce((edited, [from, to]) => edited.replace(from, to), text),
    );
refuses("a picture without a record", /does not say who made it, from what/, (root) =>
  put(root, "libraries/kites/browser/art/kite.png", picture),
);
refuses("a kind of file nobody thought of", /art\/kite\.strange does not say who made it/, (root) =>
  put(root, "libraries/kites/browser/art/kite.strange", Buffer.from([1, 0, 2])),
);
refuses(
  "a picture changed after its record",
  /light\.svg has changed since its record was written/,
  (root) => change(root, light, (text) => text.replace("20", "21")),
);
refuses("a record without a picture", /describes a file that is gone/, (root) =>
  rmSync(join(root, light)),
);
refuses(
  "a record that leaves out who made it",
  /does not say who made it, or who owns it/,
  editRecord([/^SPDX-FileCopyrightText.*\n/, ""]),
);
refuses(
  "a license that forbids passing it on",
  /has the license "LicenseRef-Fab-Standard", which is not on the list/,
  editRecord([recordLicense, "SPDX-License-Identifier: LicenseRef-Fab-Standard"]),
);
refuses(
  "a web page saved as a picture",
  /is named \.png, but holds text: a failed download/,
  (root) => put(root, "libraries/kites/browser/art/kite.png", "<html>"),
);
refuses(
  "a record that says next to nothing",
  /does not say who made it, or who owns it/,
  editRecord([/Text: .*/, "Text: x"]),
);
refuses("movement without a record", /run\.bvh does not say who made it/, (root) =>
  put(root, "libraries/kites/browser/art/run.bvh", "HIERARCHY\n"),
);
refuses("a photo that says where it was taken", /says where it was taken/, (root) =>
  put(
    root,
    "libraries/kites/browser/art/beach.jpg",
    Buffer.from("ffd8ffe100404578696600004d4d002a8825000400000001", "hex"),
  ),
);
refuses("a film that says where it was taken", /says where it was taken/, (root) =>
  put(
    root,
    "libraries/kites/browser/art/beach.mp4",
    Buffer.from("\0\0\0\u0018ftypisom\xa9xyz\0\u0012\u0015\xc7+12.3456-012.3456/", "latin1"),
  ),
);
test("the letters that announce such a place can turn up by chance", () => {
  assert.equal(whatIsPersonal("red.png", "\0\xa9xyz\u0001\u0002\u0003\u0004"), undefined);
});
refuses("a missing picture", /uses \.\/art\/kite\.png, which is not here/, (root) =>
  put(root, "libraries/kites/browser/wind.ts", 'const kite = "./art/kite.png";'),
);
refuses(
  "a picture named in the wrong capitals",
  /uses \.\/art\/Light\.svg, which is not here/,
  (root) => put(root, "libraries/kites/browser/wind.ts", 'const light = "./art/Light.svg";'),
);
refuses("a file that is too large", /is 11\.0 MB, and the limit is 10 MB/, (root) =>
  put(root, "libraries/kites/browser/art/kite.png", Buffer.alloc(11_000_000)),
);
refuses("a store's kit", /steam_api64\.dll looks like a store's kit/, (root) =>
  put(root, "libraries/kites/browser/steam_api64.dll", picture),
);
refuses("a store's kit under another name", /online\.h looks like a store's kit: it says/, (root) =>
  put(
    root,
    "libraries/kites/browser/online.h",
    `// Copyright ${["Valve", "Corporation, All rights reserved"].join(" ")}\n`,
  ),
);
refuses("a store's kit in a hidden folder", /steam_api\.h looks like a store's kit/, (root) =>
  put(root, "docs/.vendor/steam_api.h", "x"),
);
refuses("settings in a hidden folder", /\.env looks like a file of sign-ins/, (root) =>
  put(root, ".github/.env", "NAME=1"),
);
refuses("code from others without a license", /tween\.js was written by somebody else/, (root) =>
  put(root, "libraries/kites/browser/vendor/tween.js", "export const tween = 1;\n"),
);
accepts("code from others with its license", (root) => {
  put(root, "libraries/kites/browser/vendor/tween/tween.js", "export const tween = 1;\n");
  put(root, "libraries/kites/browser/vendor/tween/LICENSE", "MIT\n");
});
refuses("code that may not be passed on", /it says "do not/, (root) =>
  put(root, "libraries/kites/browser/tween.ts", `// ${["Do not", "redistribute"].join(" ")}\n`),
);
refuses("something bought for Unity", /bought in an engine's store: it says/, (root) =>
  put(root, "libraries/kites/browser/Town.cs.meta", ["AssetOrigin", "productId", "1"].join(":\n")),
);
refuses("the source of an engine", /Actor\.cpp looks like the source of an engine/, (root) =>
  put(root, "libraries/kites/browser/Engine/Source/Actor.cpp", "x"),
);
refuses(
  "engine source under another name",
  /mine\.cpp looks like the source of an engine: it says/,
  (root) =>
    put(
      root,
      "libraries/kites/browser/mine.cpp",
      `// ${["Copyright", "Epic Games, Inc. All Rights Reserved"].join(" ")}.\n`,
    ),
);
const ofOneProject = [
  "docs/demo/games/harbor/main.ts",
  "libraries/kites/browser/experiments/harbor/main.ts",
  "docs/harbor/game.json",
  "libraries/kites/browser/experiment.json",
  "libraries/kites/browser/project.godot",
  "docs/harbor/Harbor.uproject",
  "docs/harbor/ProjectSettings/ProjectVersion.txt",
];
for (const path of ofOneProject) {
  refuses(`a game or an experiment in ${path}`, /looks like a game or an experiment/, (root) =>
    put(root, path, "{}"),
  );
}
for (const folder of ["games", "experiments"]) {
  refuses(
    `a new folder ${folder}/ at the top`,
    /is not a folder this repository knows.*A game, an experiment .* lives in its own repository/,
    (root) => put(root, `${folder}/harbor/main.ts`, "export const isDeep = true;\n"),
  );
  refuses(
    `a folder ${folder}/ that a later commit deletes`,
    /main\.ts in commit \w{8} looks like a game or an experiment.*Do not push/,
    (root) => {
      put(root, `${folder}/harbor/main.ts`, "export const isDeep = true;\n");
      commit(root);
      rmSync(join(root, folder), { recursive: true });
      commit(root);
    },
  );
}
refuses("a packed game", /harbor\.pck looks like a packed game/, (root) =>
  put(root, "libraries/kites/browser/harbor.pck", picture),
);
refuses("a signing key", /release\.p12 looks like a signing key/, (root) =>
  put(root, "libraries/kites/browser/release.p12", picture),
);
refuses("an archive nobody can look into", /no check can look inside it/, (root) =>
  put(root, "libraries/kites/browser/kit.zip", picture),
);
refuses("both sides of a merge", /still holds both sides of a merge/, (root) =>
  put(root, "libraries/kites/browser/a.tscn", `${"<".repeat(7)} HEAD\n`),
);
const twoCommits = (spoil: (root: string) => void) => (root: string) => {
  spoil(root);
  commit(root);
  askGit(root, "rm", "--quiet", "--cached", "-r", ".");
  askGit(root, "clean", "--quiet", "--force", "libraries/kites");
  cpSync(join(good, "libraries/kites"), join(root, "libraries/kites"), {
    recursive: true,
  });
  commit(root);
};
refuses(
  "a store's kit that a later commit deletes",
  /kit\.h in commit \w{8} looks like a store's kit.*Do not push/,
  twoCommits((root) =>
    put(root, "libraries/kites/browser/kit.h", ["Valve", "Confidential"].join(" ")),
  ),
);
refuses(
  "a packed file that a later commit only gives another name",
  /kit\.zip in commit \w{8} looks like .*Do not push/,
  (root) => {
    put(root, "libraries/kites/browser/kit.zip", "kit\n");
    commit(root);
    askGit(root, "mv", "libraries/kites/browser/kit.zip", "libraries/kites/browser/kit.txt");
    commit(root);
  },
);
refuses(
  "a large file that a later commit deletes",
  /film\.mp4 in commit \w{8} is 11\.0 MB/,
  twoCommits((root) => put(root, "libraries/kites/browser/film.mp4", Buffer.alloc(11_000_000))),
);
test("a repository with its own layout can run just the code checks", () => {
  const root = mkdtempSync(join(elsewhere, "code-"));
  askGit(root, "init", "--quiet");
  const checkCode = () =>
    run(
      "node",
      [join(house, "tools/repository-checks/commands/check.ts"), "--root", root, "--only", "code"],
      { cwd: house },
    );
  const one = "pages/paper-moon/wing.ts";
  const other = "pages/boats/sail.ts";
  const body = Array.from({ length: 10 }, (_, step) => `fold${step}();`).join("\n");
  put(root, one, `${body}\nconst usualPort = 4730;`);
  put(root, other, `${body}\n\nopen({ port: 4730 });`);
  const refused = checkCode();
  assert.equal(refused.status, 1);
  assert.match(refused.output, /port 4730/);
  assert.match(refused.output, /same 10 lines/);
  put(root, other, body);
  put(root, list, { [one]: { copiedLines: 10 }, [other]: { copiedLines: 10 } });
  const accepted = checkCode();
  assert.equal(accepted.status, 0, accepted.output);
});
refuses("a picture hidden in code", /picture, a sound or a font is hidden inside text/, (root) =>
  put(
    root,
    "libraries/kites/browser/wind.ts",
    `const kite = "data:image/png;base64,${"iVBO".repeat(200)}";`,
  ),
);
refuses("a file of private settings", /\.env looks like a file of sign-ins/, (root) =>
  put(root, "libraries/kites/browser/.env", "NAME=1"),
);
refuses("a password in settings", /sets a password or a key/, (root) =>
  put(root, "libraries/kites/browser/online.ini", ["[Login]", `Pass${"word"}=hunter2`].join("\n")),
);
refuses("a password in JSON on one line", /sets a password or a key/, (root) =>
  put(root, "docs/online.json", `{"pass${"word"}":"example123"}`),
);
accepts("settings and words that only talk about passwords", (root) => {
  put(root, "libraries/kites/browser/online.ini", "bUsePassword=False\nPasswordHint=\n");
  put(root, "libraries/kites/browser/words/es.json", {
    password: "Contraseña",
    secret: "behind-waterfall",
  });
});

const recordOwner = "SPDX-FileCopyrightText: Melodic Software";
const recordSource = "madeFrom: One circle, no other source";
refuses(
  "an asset record with a placeholder owner",
  /uses a placeholder "unknown" for who made it/,
  editRecord([recordOwner, "SPDX-FileCopyrightText: unknown"]),
);
refuses(
  "an asset record with an external URL marked as LicenseRef-Not-Chosen",
  /came from a web address, but uses LicenseRef-Not-Chosen/,
  editRecord([recordLicense, notLicensed], [recordSource, "madeFrom: https://example.com/a.svg"]),
);
refuses(
  "our own picture without a license where everybody can read it",
  /uses LicenseRef-Not-Chosen, which is only for private repositories/,
  editRecord([recordLicense, notLicensed]),
);
accepts(
  "our own picture without a license in a private repository",
  editRecord([recordLicense, notLicensed]),
  elsewhere,
);
accepts(
  "a third-party web asset with a real redistributable license and maker",
  editRecord(
    [recordOwner, "SPDX-FileCopyrightText: Open Art Studio"],
    [recordLicense, "SPDX-License-Identifier: CC0-1.0"],
    [recordSource, "madeFrom: https://example.com/a.svg"],
  ),
);
refuses(
  "an asset record admitting commercial-game extraction",
  /records provenance that indicates a ripped or extracted commercial asset/,
  editRecord(
    [recordLicense, "SPDX-License-Identifier: CC0-1.0"],
    [recordSource, "madeFrom: ripped from a console title"],
  ),
);

test("the real command ends with an error when it refuses something", async () => {
  const root = join(workshop, "refused");
  cpSync(good, root, { recursive: true });
  const command = [
    join(house, "tools/repository-checks/commands/check.ts"),
    "--files-only",
    "--root",
    root,
  ];
  assert.equal(run("node", command, { cwd: house }).status, 0);
  put(root, "brief.txt", "Call Ada");
  const { status, output } = run("node", command, { cwd: house });
  assert.match(output, /NOT CHECKED\n {2}What the other checks would find/);
  assert.match(output, /REFUSED: 1 to correct/);
  assert.equal(status, 1);
});

test("listFiles skips sandbox character devices while keeping regular files and links", () => {
  const root = mkdtempSync(join(workshop, "char-device-"));
  cpSync(good, root, { recursive: true });
  put(root, ".env", "");
  put(root, "libraries/kites/browser/note.txt", "ok\n");
  symlinkSync("../lamps", join(root, "libraries/kites/browser/lamps"));
  const maskedPath = join(root, ".env");
  const charDeviceStat =
    process.platform === "win32" ? { isCharacterDevice: () => true } : lstatSync("/dev/null");
  const files = listFiles(root, (file: string) =>
    file === maskedPath ? charDeviceStat : lstatSync(file, { throwIfNoEntry: false }),
  );
  assert.ok(!files.includes(".env"), "character-device bind mount should be skipped");
  assert.ok(files.includes("libraries/kites/browser/note.txt"), "regular files should stay listed");
  assert.ok(
    files.includes("libraries/kites/browser/lamps"),
    "symlinks must stay listed so layout refuses them",
  );
});
