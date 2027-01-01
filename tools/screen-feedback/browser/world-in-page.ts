import type { Names } from "../core/wire.ts";
import { hearAdapter } from "./adapters/hear-adapter.ts";
import {
  type AskedOfWorld,
  answerOf,
  type CallsOfWorld,
  type ToldByWorld,
} from "./adapters/page-world.ts";
import { toBase64 } from "./base64.ts";

declare const NAMES: Names;

const { addEventListener, dispatchEvent, CustomEvent } = globalThis;
const { parse, stringify } = JSON;
const { apply } = Reflect;
const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")?.get;
const { objects, onChange, screenshot, connect, ...others } = hearAdapter();
const calls: CallsOfWorld = {
  ...others,
  ...objects,
  async screenshot() {
    const picture = await screenshot();
    return picture && toBase64(picture);
  },
  connect: () =>
    connect({
      open: () => tell({ feedback: "open", given: [] }),
      close: () => tell({ feedback: "close", given: [] }),
      keepClear: (box) => tell({ feedback: "keepClear", given: box ? [box] : [] }),
      startComment: (on) => tell({ feedback: "startComment", given: [on] }),
    }),
};

function tell(told: ToldByWorld): void {
  const event = new CustomEvent(answerOf(NAMES.world), { detail: stringify(told) });
  apply(dispatchEvent, globalThis, [event]);
}
function answer({ id, call, given }: AskedOfWorld): void {
  const said: unknown = apply(calls[call], undefined, given);
  if (said instanceof Promise) {
    said.then(
      (value: unknown) => tell({ id, value }),
      (error: unknown) =>
        tell({ id, refused: error instanceof Error ? error.message : `${error}` }),
    );
  } else if (said !== undefined) {
    tell({ id, value: said });
  }
}
onChange(() => tell({ isChanged: true }));
apply(addEventListener, globalThis, [
  NAMES.world,
  (event: Event) => {
    if (detailOf) {
      answer(parse(apply(detailOf, event, [])));
    }
  },
]);
