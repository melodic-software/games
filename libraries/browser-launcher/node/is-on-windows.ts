import { release } from "node:os";

export const isOnWindows =
  process.platform === "win32" || (process.platform === "linux" && /microsoft/i.test(release()));
