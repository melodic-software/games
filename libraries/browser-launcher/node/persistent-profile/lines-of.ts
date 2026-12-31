import type { Readable } from "node:stream";

export async function* linesOf(stream: Readable): AsyncGenerator<string> {
  let line = "";
  for await (const piece of stream.setEncoding("utf8")) {
    const [rest = "", ...others] = String(piece).split("\n");
    line += rest;
    for (const next of others) {
      yield line;
      line = next;
    }
  }
}
