import { windowsChromium } from "./windows-host/chromium.ts";

export const {
  name,
  needsGraphicsCard,
  open,
  openHeaded,
  whyNotHere,
  findGraphicsCard,
  readProcessMegabytes,
} = windowsChromium({ name: "windows-chrome", brand: "Chrome", file: "chrome.exe" });
