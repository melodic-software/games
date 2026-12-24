/** Says no in words that whoever asked may read. The reason of any other error stays on this side, because it can name a file. */
export class Refusal extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "Refusal";
    this.status = status;
  }
}
