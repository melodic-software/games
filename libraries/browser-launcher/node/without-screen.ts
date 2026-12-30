import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const { DISPLAY: _x11, WAYLAND_DISPLAY: _wayland, PATH: path = "", ...others } = process.env;

/**
 * For a test that may start a window for a person: with this environment none can appear, neither here
 * nor on the Windows around WSL, in front of whoever works there.
 */
export const environmentWithoutScreen: NodeJS.ProcessEnv = {
  ...others,
  PATH: path
    .split(delimiter)
    .filter((folder) => !existsSync(join(folder, "cmd.exe")))
    .join(delimiter),
};
