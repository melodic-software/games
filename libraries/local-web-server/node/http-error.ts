import words from "./local-web-server.en.json" with { type: "json" };

/** Says no in words that whoever asked may read. The reason of any other error stays on this side, because it can name a file. */
export class Refusal extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    if (!(Number.isInteger(status) && status >= 400 && status <= 599)) {
      throw new RangeError(words.noRefusal.replace("{status}", String(status)));
    }
    this.name = "Refusal";
    this.status = status;
  }
}
