import { fileURLToPath } from "node:url";

const SOURCE_ROOT = fileURLToPath(new URL("../../", import.meta.url)).replaceAll("\\", "/");

const formatValue = (value: unknown): string => {
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return typeof value === "string" && /^[\w.:/-]+$/.test(value)
    ? value
    : JSON.stringify(String(value));
};

const stackFrames = (error: Error): string[] =>
  String(error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .map((line) => line.trim());

function normalizedPath(location: string): string {
  let path = location;
  if (path.startsWith("file:")) {
    try {
      path = decodeURIComponent(new URL(path).pathname).replace(/^\/([A-Za-z]:)/, "$1");
    } catch {
      return "";
    }
  }
  path = path.replaceAll("\\", "/");
  return /^[A-Za-z]:/.test(path) ? path.toLowerCase() : path;
}

export function isServerFrame(frame: string | undefined, root: string = SOURCE_ROOT): boolean {
  const call = (frame ?? "").trimStart();
  const position = call.search(/(?::\d+){1,2}\)?$/);
  if (!call.startsWith("at ") || position < 0) {
    return false;
  }
  const paren = call.indexOf(" (", 3);
  const location = call.slice(paren < 0 ? 3 : paren + 2, position);
  const base = normalizedPath(root).replace(/\/?$/, "/");
  return normalizedPath(location).startsWith(base);
}

const thrownByServer = (frames: readonly string[]): boolean => isServerFrame(frames[0]);

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return JSON.stringify(typeof error);
  }
  const frames = stackFrames(error);
  const message =
    thrownByServer(frames) && error.name !== "DriverError" ? `: ${error.message}` : "";
  return JSON.stringify(`${error.name || "Error"}${message} | ${frames.join(" | ")}`);
}

export function formatEvent({ error, ...fields }: Readonly<Record<string, unknown>>): string {
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${formatValue(value)}`);
  if (error !== undefined) {
    parts.push(`error=${describeError(error)}`);
  }
  return `sql-server: ${parts.join(" ")}`;
}
