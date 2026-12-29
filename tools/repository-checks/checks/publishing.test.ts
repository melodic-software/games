import { makeGame } from "../create-game/make-game.ts";
import { put, tryChecks } from "../try-checks.ts";

const { accepts, refuses } = tryChecks((root) => {
  makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
  makeGame(root, { folder: "games/tides", engine: "unreal", mayBeSold: false });
});

const personal = ["", "home", "ada", "kites"].join("/");
refuses("a path of one computer", /names a folder that exists on one computer only/, (root) =>
  put(root, "games/kites/wind.ts", `const folder = "${personal}";`),
);
refuses(
  "a path of one computer inside a binary file",
  /names a folder that exists on one computer only/,
  (root) => put(root, "games/tides/Content/kite.uasset", Buffer.from(`\0\u0001${personal}\0`)),
);
refuses(
  "a path of one computer in two-byte text",
  /names a folder that exists on one computer only/,
  (root) =>
    put(root, "games/tides/Config/Default.ini", Buffer.from(`Folder=${personal}`, "utf16le")),
);
refuses(
  "a home folder written the Windows way",
  /names a folder that exists on one computer only/,
  (root) =>
    put(
      root,
      "games/kites/wind.ts",
      `const folder = String.raw\`${["", "", "wsl", "home", "ada", "kites"].join("\\")}\`;`,
    ),
);
refuses(
  "a home folder on a Windows drive, seen from Linux",
  /names a folder that exists on one computer only/,
  (root) =>
    put(root, "games/kites/wind.ts", `const at = "${["", "mnt", "c", "Users", "ada"].join("/")}";`),
);
accepts("a full path that names no person", (root) =>
  put(
    root,
    "games/kites/wind.ts",
    'export const examples = ["C:/Program Files/Kite/kite.exe", "D:/work/kites", "/mnt/d/work"];\n',
  ),
);
