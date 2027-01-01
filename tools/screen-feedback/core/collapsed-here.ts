import { Refused } from "./refused.ts";

export function collapsedHere(value: unknown, error: unknown): boolean | undefined {
  const [[name, isCollapsed] = [], ...others] = Object.entries(value ?? {});
  const isRefused = error instanceof Refused && error.reason === "not-set";
  const isAlone = name === "isCollapsed" && others.length === 0;
  return isRefused && isAlone && typeof isCollapsed === "boolean" ? isCollapsed : undefined;
}
