import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const { DISPLAY: _x11, WAYLAND_DISPLAY: _wayland, PATH: path = "", ...others } = process.env;

/** No program of Windows and no screen, so a test cannot open a window in front of anybody. */
export const environmentWithoutWindows: NodeJS.ProcessEnv = {
  ...others,
  PATH: path
    .split(delimiter)
    .filter((folder) => !existsSync(join(folder, "cmd.exe")))
    .join(delimiter),
  DISPLAY: ":none",
};

const releases = {
  "a Linux desktop": "6.18.0-generic",
  WSL: "6.18.0-microsoft-standard-WSL2",
};

/** The beginning of a program that believes it runs there. Import the module that is tested after it, with import(). */
export const pretendToBeOn = (computer: keyof typeof releases): string => `
import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
os.release = () => ${JSON.stringify(releases[computer])};
syncBuiltinESMExports();
`;
