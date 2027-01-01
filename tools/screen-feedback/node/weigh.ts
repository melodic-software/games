import { appendFileSync } from "node:fs";

interface Told {
  readonly type: string;
  readonly data: { readonly file?: string; readonly duration_ms?: number };
}
export default async function* weigh(events: AsyncIterable<Told>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if (type === "test:summary") {
      const seconds = ((data.duration_ms ?? 0) / 1000).toFixed(1);
      const name = data.file?.split("/").slice(-2).join("/") ?? "WHOLE";
      appendFileSync("/tmp/weights-feedback.txt", `WEIGHT ${seconds} ${name}\n`);
    }
  }
  yield "";
}
