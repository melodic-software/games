import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const { DISPLAY: _x11, WAYLAND_DISPLAY: _wayland, PATH: path = "", ...others } = process.env;

export const environmentWithoutWindows: NodeJS.ProcessEnv = {
  ...others,
  PATH: path
    .split(delimiter)
    .filter((folder) => !existsSync(join(folder, "cmd.exe")))
    .join(delimiter),
  DISPLAY: ":none",
};

export const commandPromptThatSays = (text: string): string =>
  `[ "$1" = /u ] && code=UTF-16LE || code=CP850; echo "${text}" | iconv -f UTF-8 -t $code`;

const releases = { "a Linux desktop": "6.18.0-generic", WSL: "6.18.0-microsoft-standard-WSL2" };

export const pretendToBeOn = (computer: keyof typeof releases): string => `
import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
os.release = () => ${JSON.stringify(releases[computer])};
syncBuiltinESMExports();
`;
