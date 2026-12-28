import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

/** What a command ends with when it could not do its work. A check that found something ends with 1. */
export const exitCodes = { wrongRequest: 2, missingHere: 3 };

/** Reads the words after a command. Prints its help when asked, or when a word is not known. */
export function readCommandLine<Options extends ParseArgsOptionsConfig>(
  options: Options,
  help: string,
) {
  if (process.argv.includes("--help")) {
    process.stdout.write(help);
    process.exit(0);
  }
  try {
    return parseArgs({ allowPositionals: true, options });
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n${help}`);
    process.exit(exitCodes.wrongRequest);
  }
}
