import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const { DISPLAY: _x11, WAYLAND_DISPLAY: _wayland, PATH: path = "", ...others } = process.env;

export const environmentWithoutScreen: NodeJS.ProcessEnv = {
  ...others,
  PATH: path
    .split(delimiter)
    .filter((folder) => !existsSync(join(folder, "cmd.exe")))
    .join(delimiter),
};
