import { makeGame } from "../create-game/make-game.ts";
import { put, tryChecks } from "../try-checks.ts";

const { accepts, refuses } = tryChecks((root) => {
  makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
  makeGame(root, { folder: "games/tides", engine: "unreal", mayBeSold: false });
});

const personal = ["", "home", "ada", "kites"].join("/");
const refusal = /names a folder that exists on one computer only/;
refuses("a path of one computer in a text file that CI reads only here", refusal, (root) =>
  put(root, "games/kites/wind.css", `/* ${personal} */\n`),
);
refuses("a path of one computer inside a binary file", refusal, (root) =>
  put(root, "games/tides/Content/kite.uasset", Buffer.from(`\0\x01${personal}\0`)),
);
refuses("a path of one computer behind the name of a field in a picture", refusal, (root) =>
  put(root, "games/tides/Content/kite.png", Buffer.from(`\x89PNG\0tEXtSource\0${personal}`)),
);
refuses("a path of one computer in two-byte text", refusal, (root) =>
  put(root, "games/tides/Config/Default.ini", Buffer.from(`Folder=${personal}`, "utf16le")),
);
refuses("a home folder written the Windows way", refusal, (root) =>
  put(
    root,
    "games/kites/wind.ts",
    `const folder = String.raw\`${["", "", "wsl", "home", "ada", "kites"].join("\\")}\`;`,
  ),
);
refuses("a home folder on a Windows drive, seen from Linux", refusal, (root) =>
  put(root, "games/kites/wind.ts", `const at = "${["", "mnt", "c", "Users", "ada"].join("/")}";`),
);
accepts("a full path that names no person", (root) =>
  put(
    root,
    "games/kites/wind.ts",
    'export const examples = ["C:/Program Files/Kite/kite.exe", "D:/work/kites", "/mnt/d/work"];\n',
  ),
);
accepts("a path in code, which the shared check refuses", (root) =>
  put(root, "games/kites/wind.ts", `export const folder = "${personal}";\n`),
);
