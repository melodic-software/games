import { windowsChromium } from "./windows-host/chromium.ts";

export const {
  name,
  needsGraphicsCard,
  open,
  openForPerson,
  findGraphicsCard,
  readProcessMegabytes,
} = windowsChromium({ name: "windows-chrome", brand: "Chrome", file: "chrome.exe" });
