import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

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
    process.exit(2);
  }
}
