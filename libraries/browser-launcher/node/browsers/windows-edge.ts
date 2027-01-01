import { windowsChromium } from "./windows-host/chromium.ts";

export const { name, needsGraphicsCard, open, openHeaded, findGraphicsCard, readProcessMegabytes } =
  windowsChromium({ name: "windows-edge", brand: "Edge", file: "msedge.exe" });
