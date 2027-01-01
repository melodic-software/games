import { bundle } from "./bundle.ts";

/** The script of "./in-page.ts" with all that it needs, for a page that loads it as a module. */
export const inPageScript = (): Promise<string> => bundle("in-page.ts", { isModule: true });
