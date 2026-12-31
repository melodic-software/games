import { windowsChromium } from "./windows-host/chromium.ts";

export const { name, needsGraphicsCard, open, forPerson, findGraphicsCard, readProcessMegabytes } =
  windowsChromium({
    name: "windows-edge",
    brand: "Edge",
    file: "msedge.exe",
  });
