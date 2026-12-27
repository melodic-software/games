import { windowsChromium } from "./windows/chromium.ts";

export const { name, needsGraphicsCard, open, findGraphicsCard, readProcessMegabytes } =
  windowsChromium({
    name: "windows-chrome",
    title: "Chrome",
    file: "chrome.exe",
  });
