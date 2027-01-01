import { release } from "node:os";

/** True in WSL as well, where a person sees the windows of Windows. */
export const isOnWindows =
  process.platform === "win32" || (process.platform === "linux" && /microsoft/i.test(release()));
