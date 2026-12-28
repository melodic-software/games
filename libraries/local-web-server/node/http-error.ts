import { constants as http } from "node:http2";

import words from "./local-web-server.en.json" with { type: "json" };

const { HTTP_STATUS_BAD_REQUEST: firstRefusal } = http;
const lastRefusal = 599;

/** Says no in words that whoever asked may read. The reason of any other error stays on this side, because it can name a file. */
export class Refusal extends Error {
  readonly status: number;

  constructor(message: string, status = firstRefusal) {
    super(message);
    if (!(Number.isInteger(status) && status >= firstRefusal && status <= lastRefusal)) {
      throw new RangeError(words.noRefusal.replace("{status}", String(status)));
    }
    this.name = "Refusal";
    this.status = status;
  }
}
