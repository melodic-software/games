import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

/** Reads the words after a command. Prints its help when asked, or when a word is not known. */
export function readCommandLine<Options extends ParseArgsOptionsConfig>(
  options: Options,
  help: string,
) {
  try {
    const read = parseArgs({ allowPositionals: true, options });
    if (!process.argv.includes("--help")) {
      return read;
    }
  } catch (error) {
    if (!process.argv.includes("--help")) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n${help}`);
      process.exit(2);
    }
  }
  process.stdout.write(help);
  process.exit(0);
}
