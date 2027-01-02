import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { openRepository } from "../repository.ts";
import {
  addCommand,
  addLibraryWithPicture,
  addTool,
  addWholeTool,
  merge,
  put,
  tryRules,
} from "../try-rules.ts";
import { realUsers } from "./uses.ts";

const { accepts, refuses, inspectAfter, good, workshop } = tryRules((root) => {
  addLibraryWithPicture(root, "kites");
  addLibraryWithPicture(root, "lamps");
  addTool(root, "counting");
});
const counting = "libraries/counting";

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
    merge(root, "libraries/kites/package.json", { imports: { "#two.ts": "./browser/two.ts" } });
    put(root, "libraries/kites/browser/one.ts", 'import "#two.ts";\n');
    put(root, "libraries/kites/browser/two.ts", 'import "./one.ts";\n');
  },
);
accepts("files that share a third, and a cycle in code that others wrote", (root) => {
  put(root, "libraries/kites/browser/one.ts", 'import "./two.ts";\nimport "./three.ts";\n');
  put(root, "libraries/kites/browser/two.ts", 'import "./three.ts";\n');
  put(root, "libraries/kites/browser/three.ts", "export {};\n");
  put(root, "libraries/kites/browser/vendor/knot/a.ts", 'import "./b.ts";\n');
  put(root, "libraries/kites/browser/vendor/knot/b.ts", 'import "./a.ts";\n');
  put(root, "libraries/kites/browser/vendor/knot/LICENSE", "MIT\n");
});

const usesClock = (root: string): void =>
  merge(root, `${counting}/package.json`, { devDependencies: { "@melodic-software/timing": "*" } });
refuses(
  "a library whose entry point is elsewhere",
  /has another entry point than the rest, or none/,
  (root) => merge(root, `${counting}/package.json`, { exports: "./next.ts" }),
);
refuses("a module under another name", /Write "name": "@melodic-software\/counting"/, (root) =>
  merge(root, `${counting}/package.json`, { name: "@melodic-software/numbers" }),
);
refuses(
  "a command that others use, with every file open to them",
  /timing\/package\.json is used by libraries\/counting, and has no entry point/,
  (root) => {
    addCommand(root);
    usesClock(root);
  },
);
accepts("a command that nobody uses, and a library that offers one more file", (root) => {
  addCommand(root);
  merge(root, `${counting}/package.json`, {
    exports: { ".": "./core/index.ts", "./colors.json": "./colors.json" },
  });
});
refuses(
  "a star in an entry point that lets out code",
  /counting\/package\.json has a star in an entry point, so \.\/\S+\.ts can be imported/,
  (root) =>
    merge(root, `${counting}/package.json`, {
      exports: { ".": "./core/index.ts", "./*": [{ types: null, default: "./*" }] },
    }),
);
accepts("a star in an entry point that lets out only pictures", (root) => {
  merge(root, `${counting}/package.json`, {
    exports: { ".": "./core/index.ts", "./pictures/*": "./core/pictures/*" },
  });
  put(root, `${counting}/core/pictures/dot.json`, { size: 1 });
});
accepts("a command that says what others may use", (root) => {
  addCommand(root, { exports: { "./clock.ts": "./clock.ts" } });
  usesClock(root);
});
refuses(
  "a module that is read behind its entry points",
  /look\.ts:2 looks for the folder of a module, to read what lies behind its entry points/,
  (root) =>
    put(
      root,
      "libraries/kites/browser/look.ts",
      'const other = "@melodic-software/counting";\nexport const look = join(dirname(fileURLToPath(import.meta.resolve(other))), "look.css");\n',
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
  put(root, `${folder}/commands/wave.tool.json`, { settings: { count: { adapters } } });
};
accepts("a tool whose adapters lie in a package that it asks for", (root) => {
  cardWithAdapters(root);
  merge(root, `${whole}/package.json`, { dependencies: { "@melodic-software/counting": "*" } });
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
    merge(root, `${whole}/package.json`, { dependencies: { "@orchard/ways": "1.0.0" } });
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
  merge(root, `${whole}/package.json`, { dependencies: { "@melodic-software/counting": "*" } });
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
    merge(root, `${whole}/package.json`, { dependencies: { "@melodic-software/counting": "*" } });
  },
);
refuses(
  "a tool that takes anything but adapters from a package that it asks for",
  /wave\.tool\.json reaches outside its own folder/,
  (root) => {
    cardWithAdapters(root);
    merge(root, `${whole}/package.json`, { dependencies: { "@melodic-software/counting": "*" } });
    merge(root, `${whole}/commands/wave.tool.json`, {
      settings: { count: { file: "../../counting/core/index.ts" } },
    });
  },
);
refuses("a loose file at the top of a package", /flags\/notes\.txt lies loose/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/notes.txt`, "Wave\n");
});
refuses("a README at the top of a module", /flags\/README\.md lies loose/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/README.md`, "# Waves\n");
});
refuses(
  "a file beside the formats that is neither a format nor an example",
  /flags\/schemas\/notes\.txt is in a contract, which holds only formats and examples/,
  (root) => {
    addWholeTool(root, "flags");
    put(root, `${whole}/schemas/notes.txt`, "Wave\n");
  },
);
const addTargets = (root: string, ...languages: string[]): void => {
  const targets = languages.map((language) => [language, { test: ["node", "--test"] }]);
  put(root, `${whole}/module.json`, {
    summary: "Waves",
    useWhen: ["You wave"],
    targets: Object.fromEntries(targets),
  });
  for (const language of languages) {
    put(root, `${whole}/${language}/wave.txt`, "Wave\n");
  }
};
refuses(
  "targets in two languages without a format that they share",
  /libraries\/flags has several targets with nothing they agree on/,
  (root) => addTargets(root, "csharp", "shaders"),
);
refuses(
  "code for others to import that is no package",
  /libraries\/flags\/typescript cannot be used by anybody\. Add package\.json/,
  (root) => addTargets(root, "typescript"),
);
refuses("a folder of a package that says no place", /flags\/things is not named in/, (root) => {
  addWholeTool(root, "flags");
  put(root, `${whole}/things/one.ts`, "export const one = 1;\n");
});
refuses(
  "a package whose entry point is no index of its folders",
  /flags\/package\.json has another entry point .* Write "exports": "\.\/browser\/index\.ts" or /,
  (root) => {
    addWholeTool(root, "flags");
    merge(root, `${whole}/package.json`, { exports: "./node/read.ts" });
  },
);
refuses("a package under another name", /Write "name": "@melodic-software\/flags"/, (root) => {
  addWholeTool(root, "flags");
  merge(root, `${whole}/package.json`, { name: "@melodic-software/flags-command" });
});
refuses("a package without its module.json", /flags\/ has no module\.json/, (root) => {
  addWholeTool(root, "flags");
  rmSync(join(root, whole, "module.json"));
});

const twoJobs = `export function ${["load", "Or", "Save"].join("")}(): void {}\n`;
refuses(
  "a name in shared code that hides two jobs",
  /calls something loadOrSave, and "or"/,
  (root) => put(root, `${counting}/core/keep.ts`, twoJobs),
);
accepts("a name that only sounds like it", (root) =>
  put(root, `${counting}/core/keep.ts`, "export const orderOfSand = 1;\n"),
);
accepts("the same words in a comment and in a text", (root) =>
  put(
    root,
    `${counting}/core/keep.ts`,
    '// Takes a function or a number, and a type and a size\nexport const say = "a class or an enum";\n',
  ),
);
accepts("the same name in code that others wrote, or that was made from a format", (root) => {
  put(root, `${counting}/core/vendor/knot/keep.ts`, twoJobs);
  put(root, `${counting}/core/vendor/knot/LICENSE`, "MIT\n");
  put(root, `${counting}/schemas/keep.schema.json`, {
    title: ["Load", "Or", "Save"].join(""),
    type: "object",
  });
  put(root, `${counting}/schemas/keep.example.json`, {});
  put(root, `${counting}/core/kept.ts`, 'export type { LoadOrSave } from "./generated/keep.ts";\n');
});

const usesCounting = (root: string, folder: string, version = "*"): void => {
  merge(root, `${folder}/package.json`, {
    dependencies: { "@melodic-software/counting": version },
  });
  put(root, `${folder}/browser/count.ts`, 'export { next } from "@melodic-software/counting";\n');
};
accepts("a module that nobody uses yet", (root) =>
  merge(root, `${counting}/module.json`, { provenBy: undefined }),
);
refuses(
  "a module with a test that is only promised",
  /promises a test that does not exist/,
  (root) =>
    put(root, `${counting}/core/more.test.ts`, 'test("counts down", { todo: true }, () => {});\n'),
);
const usersAfter = (change: (root: string) => void): string[] => {
  const root = mkdtempSync(join(workshop, "uses-"));
  cpSync(good, root, { recursive: true });
  change(root);
  return realUsers(openRepository(root), "libraries/counting");
};
test("a library that only promises its test is no use", () => {
  const users = usersAfter((root) => {
    usesCounting(root, "libraries/kites");
    usesCounting(root, "libraries/lamps");
    put(root, "libraries/lamps/browser/lamp.test.ts", 'test.todo("goes out");\n');
  });
  assert.deepEqual(users, ["libraries/kites"]);
});
test("a use that is only asked for, or only in a test, is none", () => {
  const users = usersAfter((root) => {
    usesCounting(root, "libraries/kites");
    rmSync(join(root, "libraries/kites/browser/count.ts"));
    usesCounting(root, "libraries/lamps");
    rmSync(join(root, "libraries/lamps/browser/count.ts"));
    put(
      root,
      "libraries/lamps/browser/count.test.ts",
      'import { next } from "@melodic-software/counting";\n',
    );
  });
  assert.deepEqual(users, []);
});
const asksForCounting = 'import "@melodic-software/counting";\n';
test("two targets of one module are one use", () => {
  const users = usersAfter((root) => {
    put(root, "libraries/flags/core/index.ts", asksForCounting);
    put(root, "libraries/flags/threejs/index.ts", asksForCounting);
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
  [
    "through another of its entry points",
    "wind.ts",
    'import "@melodic-software/counting/more.ts";\n',
  ],
  ["in a page's own look", "wind.css", '@import "@melodic-software/counting/look.css";\n'],
  ["by its folder", "wind.cfg", "path=libraries/counting/csharp\n"],
] as const) {
  test(`a use ${name} counts`, () => {
    assert.deepEqual(
      usersAfter((root) => put(root, `libraries/kites/browser/${path}`, text)),
      ["libraries/kites"],
    );
  });
}
for (const [name, path, text] of [
  ["in a fixture", "libraries/kites/browser/fixtures/count.ts", asksForCounting],
  ["in a file for people", "libraries/kites/browser/wind.md", '"@melodic-software/counting"\n'],
  [
    "that is only a comment",
    "libraries/kites/browser/wind.ts",
    '// Like "@melodic-software/counting"\n',
  ],
  [
    "of a module with a longer name",
    "libraries/kites/browser/wind.ts",
    'import "@melodic-software/counting-up";\n',
  ],
  ["of its own tests", "libraries/counting/three/index.ts", asksForCounting],
] as const) {
  test(`a use ${name} does not count`, () => {
    assert.deepEqual(
      usersAfter((root) => put(root, path, text)),
      [],
    );
  });
}

test("a library that names another module by its path", async () => {
  const told = await inspectAfter((root) => {
    put(root, "libraries/kites/browser/wind.ts", 'import "../../counting/core/index.ts";\n');
    merge(root, "libraries/kites/package.json", { config: { settings: "../../docs/wind.json" } });
  });
  assert.match(told, /outside its own folder: \S+counting\S+ Ask for the tool by its name/);
  assert.match(told, /outside its own folder: \S+wind\.json\. Move what both need to libraries\//);
});
refuses(
  "a library that asks for another module by its path",
  /kites\/package\.json reaches outside its own folder: \.\.\/counting/,
  (root) =>
    merge(root, "libraries/kites/package.json", {
      dependencies: { "@melodic-software/counting": "file:../counting" },
    }),
);
refuses(
  "a library that asks for a module that does not exist",
  /asks for @melodic-software\/numbers, which is no module in libraries\/ or tools\/, and/,
  (root) =>
    merge(root, "libraries/kites/package.json", {
      dependencies: { "@melodic-software/numbers": "*" },
    }),
);
