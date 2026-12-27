import { windowsChromium } from "./windows/chromium.ts";

export const { name, needsGraphicsCard, open, findGraphicsCard, readProcessMegabytes } =
  windowsChromium({
    name: "windows-edge",
    title: "Edge",
    file: "msedge.exe",
  });
