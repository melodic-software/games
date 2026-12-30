import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

import { house, openRepository, readJson, readText } from "../repository.ts";
import {
  addCommand,
  addLibraryWithPicture,
  addTool,
  addWholeTool,
  merge,
  put,
  tryChecks,
} from "../try-checks.ts";
import { realUsers } from "./uses.ts";

const { accepts, refuses, inspectAfter, good, workshop, elsewhere } = tryChecks((root) => {
  addLibraryWithPicture(root, "kites");
  addLibraryWithPicture(root, "lamps");
  addTool(root, "counting");
});
const part = "libraries/counting";
const kites = "libraries/kites";

refuses(
  "files that import each other, also through a third",
  /libraries\/kites\/browser\/one\.ts imports itself: libraries\/kites\/browser\/one\.ts -> .*two\.ts -> .*three\.ts -> /,
  (root) => {
    put(
      root,
      "libraries/kites/browser/one.ts",
      'import { two } from "./two.ts";\nexport const one = two;\n',
    );
    put(root, "libraries/kites/browser/two.ts", 'export {\n  three as two,\n} from "./three";\n');
    put(root, "libraries/kites/browser/three.ts", 'import { one } from "./one.ts";\n');
  },
);
for (const statement of ['import type from "./one.ts"', 'import type , { one } from "./one.ts"']) {
  refuses(
    `files that import each other, also by the name "type": ${statement}`,
    /libraries\/kites\/browser\/one\.ts imports itself: /,
    (root) => {
      put(
        root,
        "libraries/kites/browser/one.ts",
        'import "./two.ts";\nexport const one = 1;\nexport default one;\n',
      );
      put(root, "libraries/kites/browser/two.ts", `${statement};\n`);
    },
  );
}
accepts("files that need each other only by a type, which loads nothing", (root) => {
  put(
    root,
    "libraries/kites/browser/one.ts",
    'import { two } from "./two.ts";\nexport const one = two;\n',
  );
  put(
    root,
    "libraries/kites/browser/two.ts",
    'import type { one } from "./one.ts";\nexport const two = 2;\n',
  );
  put(
    root,
    "libraries/kites/browser/three.ts",
    'import "./two.ts";\nexport type {\n  one,\n} from "./one.ts";\n',
  );
  put(root, "libraries/kites/browser/four.ts", 'import type { five } from "./five.ts";\n');
  put(root, "libraries/kites/browser/five.ts", 'import "./four.ts";\nexport const five = 5;\n');
  put(root, "libraries/kites/browser/six.ts", 'import type from from "./seven.ts";\n');
  put(root, "libraries/kites/browser/seven.ts", 'import "./six.ts";\nexport default 7;\n');
});
refuses(
  "files that import each other by a name that only their package knows",
  /libraries\/kites\/browser\/one\.ts imports itself: libraries\/kites\/browser\/one\.ts -> libraries\/kites\/browser\/two\.ts -> /,
  (root) => {
    merge(root, "libraries/kites/package.json", {
      imports: { "#two.ts": "./browser/two.ts" },
    });
    put(root, "libraries/kites/browser/one.ts", 'import "#two.ts";\n');
    put(root, "libraries/kites/browser/two.ts", 'import "./one.ts";\n');
  },
);
accepts("files that share a third, and a circle in code that others wrote", (root) => {
  put(root, "libraries/kites/browser/one.ts", 'import "./two.ts";\nimport "./three.ts";\n');
  put(root, "libraries/kites/browser/two.ts", 'import "./three.ts";\n');
  put(root, "libraries/kites/browser/three.ts", "export {};\n");
  put(root, "libraries/kites/browser/vendor/knot/a.ts", 'import "./b.ts";\n');
  put(root, "libraries/kites/browser/vendor/knot/b.ts", 'import "./a.ts";\n');
  put(root, "libraries/kites/browser/vendor/knot/LICENSE", "MIT\n");
});

const usesClock = (root: string): void =>
  merge(root, `${part}/package.json`, {
    devDependencies: { "@melodic-software/timing": "*" },
  });
refuses("a library whose door is elsewhere", /has another door than the rest, or none/, (root) =>
  merge(root, `${part}/package.json`, { exports: "./next.ts" }),
);
refuses("a part under another name", /Write "name": "@melodic-software\/counting"/, (root) =>
  merge(root, `${part}/package.json`, { name: "@melodic-software/numbers" }),
);
refuses(
  "a command that others use, with every file open to them",
  /timing\/package\.json is used by libraries\/counting, and has no door/,
  (root) => {
    addCommand(root);
    usesClock(root);
  },
);
accepts("a command that nobody uses, and a library that offers one more file", (root) => {
  addCommand(root);
  merge(root, `${part}/package.json`, {
    exports: { ".": "./core/index.ts", "./colors.json": "./colors.json" },
  });
});
refuses(
  "a star in a door that lets out code",
  /counting\/package\.json has a star in its door, so \.\/\S+\.ts can be imported/,
  (root) =>
    merge(root, `${part}/package.json`, {
      exports: {
        ".": "./core/index.ts",
        "./*": [{ types: null, default: "./*" }],
      },
    }),
);
accepts("a star in a door that lets out only pictures", (root) => {
  merge(root, `${part}/package.json`, {
    exports: { ".": "./core/index.ts", "./pictures/*": "./core/pictures/*" },
  });
  put(root, `${part}/core/pictures/dot.json`, { size: 1 });
});
accepts("a command that says what others may use", (root) => {
  addCommand(root, { exports: { "./clock.ts": "./clock.ts" } });
  usesClock(root);
});
accepts("an add-on for an engine, which has its own names and no door", (root) => {
  const ignored = "create-game/templates/unity/.gitignore";
  put(root, `${part}/unity/.gitignore`, readText(house, `tools/repository-checks/${ignored}`));
  merge(root, `${part}/module.json`, {
    pieces: {
      typescript: { test: ["node", "--test"] },
      unity: { notTested: "It is a try" },
    },
  });
  put(root, `${part}/unity/package.json`, {
    name: "com.melodic-software.counting",
  });
  put(root, `${part}/unity/count.test.cs`, '// Reads "../schemas/count.example.json"\n');
});
refuses(
  "a part that is read behind its door",
  /look\.ts:2 looks for the folder of a part, to read what lies behind its door/,
  (root) =>
    put(
      root,
      "libraries/kites/browser/look.ts",
      'const part = "@melodic-software/counting";\nexport const look = join(dirname(fileURLToPath(import.meta.resolve(part))), "look.css");\n',
    ),
);

accepts("a tool that is one package, whose folders import from each other", (root) => {
  addWholeTool(root, "flags");
});
const whole = "libraries/flags";
refuses("one package that reaches into another by its path", /read\.ts reaches outside/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/node/read.ts`, 'import "../../counting/core/index.ts";\n');
});
const cardWithAdapters = (root: string, adapters = "@melodic-software/counting/counters"): void => {
  const folder = addWholeTool(root, "flags");
  put(root, `${folder}/commands/wave.tool.json`, {
    settings: { count: { adapters } },
  });
};
accepts("a tool whose adapters lie in a package that it asks for", (root) => {
  cardWithAdapters(root);
  merge(root, `${whole}/package.json`, {
    dependencies: { "@melodic-software/counting": "*" },
  });
});
refuses(
  "a tool whose adapters lie in a package that it does not ask for",
  /wave\.tool\.json takes its adapters from @melodic-software\/counting\/counters, which is no/,
  cardWithAdapters,
);
refuses(
  "a tool whose adapters lie in a package that only its tests ask for",
  /wave\.tool\.json takes its adapters from @melodic-software\/counting\/counters, which is no/,
  (root) => {
    cardWithAdapters(root);
    merge(root, `${whole}/package.json`, {
      devDependencies: { "@melodic-software/counting": "*" },
    });
  },
);
refuses(
  "a tool whose adapters lie in the package of a stranger",
  /wave\.tool\.json takes its adapters from @orchard\/ways\/counters, which is no/,
  (root) => {
    cardWithAdapters(root, "@orchard/ways/counters");
    merge(root, `${whole}/package.json`, {
      dependencies: { "@orchard/ways": "1.0.0" },
    });
  },
);
const cardThatExtends = (root: string): void => {
  const folder = addWholeTool(root, "flags");
  put(root, `${folder}/commands/wave.tool.json`, {
    extends: "@melodic-software/counting/count.tool.json",
  });
};
accepts("a tool that extends the card of a package that it asks for", (root) => {
  cardThatExtends(root);
  merge(root, `${whole}/package.json`, {
    dependencies: { "@melodic-software/counting": "*" },
  });
});
refuses(
  "a tool that extends the card of a package that it does not ask for",
  /wave\.tool\.json takes its card from @melodic-software\/counting\/count\.tool\.json, which is no/,
  cardThatExtends,
);
refuses(
  "a tool that names adapters of a package by their path, also when it asks for that package",
  /wave\.tool\.json reaches outside its own folder/,
  (root) => {
    cardWithAdapters(root, "../../counting/core/counters");
    merge(root, `${whole}/package.json`, {
      dependencies: { "@melodic-software/counting": "*" },
    });
  },
);
refuses(
  "a tool that takes anything but adapters from a package that it asks for",
  /wave\.tool\.json reaches outside its own folder/,
  (root) => {
    cardWithAdapters(root);
    merge(root, `${whole}/package.json`, {
      dependencies: { "@melodic-software/counting": "*" },
    });
    merge(root, `${whole}/commands/wave.tool.json`, {
      settings: { count: { file: "../../counting/core/index.ts" } },
    });
  },
);
refuses("a loose file at the top of a package", /flags\/notes\.txt lies loose/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/notes.txt`, "Wave\n");
});
refuses("a README at the top of a capability", /flags\/README\.md lies loose/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/README.md`, "# Waves\n");
});
refuses("a folder of a package that says no place", /flags\/things is not named in/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/things/one.ts`, "export const one = 1;\n");
});
refuses(
  "a package whose door is no index of its folders",
  /flags\/package\.json has another door .* Write "exports": "\.\/browser\/index\.ts" or /,
  (root) => {
    addWholeTool(root, "flags");
    merge(root, `${whole}/package.json`, { exports: "./node/read.ts" });
  },
);
refuses("a package under another name", /Write "name": "@melodic-software\/flags"/, (root) => {
  addWholeTool(root, "flags");
  merge(root, `${whole}/package.json`, {
    name: "@melodic-software/flags-command",
  });
});
refuses("an engine in the folder of a package for browsers", /but names one: Godot/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/browser/pole.ts`, 'export const made = "Godot";\n');
});
refuses("a package without its module.json", /flags\/ has no module\.json/, (root) => {
  addWholeTool(root, "flags");
  rmSync(join(root, whole, "module.json"));
});

const twoJobs = `export function ${["load", "Or", "Save"].join("")}(): void {}\n`;
refuses(
  "a name in shared code that hides two jobs",
  /calls something loadOrSave, and "or"/,
  (root) => put(root, `${part}/core/keep.ts`, twoJobs),
);
accepts("a name that only sounds like it", (root) =>
  put(root, `${part}/core/keep.ts`, "export const orderOfSand = 1;\n"),
);
accepts("the same words in a comment and in a text", (root) =>
  put(
    root,
    `${part}/core/keep.ts`,
    '// Takes a function or a number, and a type and a size\nexport const say = "a class or an enum";\n',
  ),
);
accepts("the same name in code that others wrote, or that was made from a format", (root) => {
  put(root, `${part}/core/vendor/knot/keep.ts`, twoJobs);
  put(root, `${part}/core/vendor/knot/LICENSE`, "MIT\n");
  put(root, `${part}/schemas/keep.schema.json`, {
    title: ["Load", "Or", "Save"].join(""),
    type: "object",
  });
  put(root, `${part}/schemas/keep.example.json`, {});
  put(root, `${part}/core/kept.ts`, 'export type { LoadOrSave } from "./generated/keep.ts";\n');
});

const usesPart = (root: string, folder: string, version = "*"): void => {
  merge(root, `${folder}/package.json`, {
    dependencies: { "@melodic-software/counting": version },
  });
  put(root, `${folder}/browser/count.ts`, 'export { next } from "@melodic-software/counting";\n');
};
accepts("a part that nobody uses yet", (root) =>
  merge(root, `${part}/module.json`, { provenBy: undefined }),
);
refuses("a part with a test that is only promised", /promises a test that does not exist/, (root) =>
  put(root, `${part}/core/more.test.ts`, 'test("counts down", { todo: true }, () => {});\n'),
);
const usersAfter = (change: (root: string) => void): string[] => {
  const root = mkdtempSync(join(workshop, "uses-"));
  cpSync(good, root, { recursive: true });
  change(root);
  return realUsers(openRepository(root), "libraries/counting");
};
test("a library that only promises its test is no use", () => {
  const users = usersAfter((root) => {
    usesPart(root, "libraries/kites");
    usesPart(root, "libraries/lamps");
    put(root, "libraries/lamps/browser/lamp.test.ts", 'test.todo("goes out");\n');
  });
  assert.deepEqual(users, ["libraries/kites"]);
});
test("a use that is only asked for, or only in a test, is none", () => {
  const users = usersAfter((root) => {
    usesPart(root, "libraries/kites");
    rmSync(join(root, "libraries/kites/browser/count.ts"));
    usesPart(root, "libraries/lamps");
    rmSync(join(root, "libraries/lamps/browser/count.ts"));
    put(
      root,
      "libraries/lamps/browser/count.test.ts",
      'import { next } from "@melodic-software/counting";\n',
    );
  });
  assert.deepEqual(users, []);
});
const asksForPart = 'import "@melodic-software/counting";\n';
test("two pieces of one part are one use", () => {
  const users = usersAfter((root) => {
    put(root, "libraries/flags/core/index.ts", asksForPart);
    put(root, "libraries/flags/threejs/index.ts", asksForPart);
  });
  assert.deepEqual(users, ["libraries/flags"]);
});
test("one package has the uses of others, and not its own", () => {
  const root = mkdtempSync(join(workshop, "uses-"));
  cpSync(good, root, { recursive: true });
  addWholeTool(root, "flags");
  put(root, `${whole}/node/own.ts`, 'import "@melodic-software/flags";\n');
  put(root, "libraries/kites/browser/wave.ts", 'import "@melodic-software/flags";\n');
  assert.deepEqual(realUsers(openRepository(root), whole), ["libraries/kites"]);
});
for (const [name, path, text] of [
  ["through another file of its door", "wind.ts", 'import "@melodic-software/counting/more.ts";\n'],
  ["in a page's own look", "wind.css", '@import "@melodic-software/counting/look.css";\n'],
  ["by its folder, as an engine does", "wind.cfg", "path=libraries/counting/godot\n"],
] as const) {
  test(`a use ${name} counts`, () => {
    assert.deepEqual(
      usersAfter((root) => put(root, `libraries/kites/browser/${path}`, text)),
      ["libraries/kites"],
    );
  });
}
for (const [name, path, text] of [
  ["in a starter", "tools/repository-checks/create-game/templates/browser/count.ts", asksForPart],
  ["in a fixture", "libraries/kites/browser/fixtures/count.ts", asksForPart],
  ["in a file for people", "libraries/kites/browser/wind.md", '"@melodic-software/counting"\n'],
  [
    "that is only a comment",
    "libraries/kites/browser/wind.ts",
    '// Like "@melodic-software/counting"\n',
  ],
  [
    "of a part with a longer name",
    "libraries/kites/browser/wind.ts",
    'import "@melodic-software/counting-up";\n',
  ],
  ["of its own tests", "libraries/counting/three/index.ts", asksForPart],
] as const) {
  test(`a use ${name} does not count`, () => {
    assert.deepEqual(
      usersAfter((root) => put(root, path, text)),
      [],
    );
  });
}

const pathFromKites = (root: string, path: string): string =>
  relative(join(root, kites, "browser"), join(root, path));
const linkPart = (root: string, path = "libraries/counting"): void => {
  const copy = join(root, "../copy");
  mkdirSync(copy, { recursive: true });
  cpSync(join(good, "libraries"), join(copy, "libraries"), { recursive: true });
  put(copy, "tools/repository-checks/commands/check.ts", "");
  rmSync(join(root, "libraries/counting"), { recursive: true });
  usesPart(root, "libraries/kites", `file:${relative(join(root, kites), join(copy, path))}`);
};
const letServerRead = (root: string, path: string): void =>
  put(
    root,
    "libraries/kites/browser/vite.config.ts",
    `export default ["${pathFromKites(root, path)}"];\n`,
  );
accepts(
  "a private repository that links a part, and lets its server read the copy",
  (root) => {
    linkPart(root);
    letServerRead(root, "../copy");
  },
  elsewhere,
);
accepts(
  "a private repository that links a part whose package lies at its top",
  (root) => {
    linkPart(root);
    addWholeTool(join(root, "../copy"), "flags");
    merge(root, "libraries/kites/package.json", {
      dependencies: {
        "@melodic-software/flags": `file:${relative(join(root, kites), join(root, "../copy", whole))}`,
      },
    });
    put(
      root,
      "libraries/kites/browser/count.ts",
      'export { highest } from "@melodic-software/flags";\n',
    );
  },
  elsewhere,
);
test("a private repository that names a linked part by its path outside its package.json", async () => {
  const told = await inspectAfter((root) => {
    linkPart(root);
    const target = pathFromKites(root, "../copy/libraries/counting");
    put(root, "libraries/kites/browser/wind.json", { part: target });
  }, elsewhere);
  assert.match(told, /wind\.json reaches outside its own folder/);
});
refuses(
  "a public library that links a part by its path",
  /reaches outside its own folder: \.\.[\s\S]*asks for @melodic-software\/counting, which is no tool/,
  (root) => linkPart(root),
);
refuses(
  "a public library that lets its server read a copy",
  /vite\.config\.ts reaches outside/,
  (root) => {
    linkPart(root);
    letServerRead(root, "../copy");
  },
);
test("a private repository that links a part and goes around its door, or links something else", async () => {
  const told = await inspectAfter((root) => {
    linkPart(root, "libraries/counting/core");
    const copy = pathFromKites(root, "../copy");
    put(
      root,
      "libraries/kites/browser/wind.ts",
      `import "${copy}/libraries/counting/core/a.ts";\n`,
    );
    put(root, "libraries/kites/browser/wind.json", { copy });
    letServerRead(root, "../other");
  }, elsewhere);
  assert.match(told, /asks for @melodic-software\/counting, which is no tool/);
  assert.match(told, /wind\.ts reaches outside .* npm install \.\.\/copy\/libraries\/counting/);
  assert.match(told, /wind\.json reaches outside/);
  assert.match(told, /vite\.config\.ts reaches outside its own folder: \S+\/other/);
});
test("a private repository that links a part under another name", async () => {
  const told = await inspectAfter((root) => {
    linkPart(root);
    const { dependencies } = readJson(root, "libraries/kites/package.json");
    const path = dependencies["@melodic-software/counting"];
    merge(root, "libraries/kites/package.json", {
      dependencies: { "@melodic-software/numbers": path },
    });
  }, elsewhere);
  assert.match(told, /asks for @melodic-software\/numbers, which is no tool/);
});
