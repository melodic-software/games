import { windowsChromium } from "./windows-host/chromium.ts";

export const {
  name,
  needsGraphicsCard,
  open,
  whyNotHere,
  headed,
  findGraphicsCard,
  readProcessMegabytes,
} = windowsChromium({ name: "windows-chrome", brand: "Chrome", file: "chrome.exe" });
