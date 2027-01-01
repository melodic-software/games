import type { Names } from "../core/wire.ts";
import type { ObjectOnCanvas } from "./adapter.ts";
import { hearAdapter } from "./adapters/hear-adapter.ts";
import { type AskedOfWorld, answerOf } from "./adapters/page-world.ts";

declare const NAMES: Names;

const { addEventListener, dispatchEvent, CustomEvent } = globalThis;
const { parse, stringify } = JSON;
const { apply } = Reflect;
const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")?.get;
const { pause: hold, objects: things } = hearAdapter();

function answer(asked: AskedOfWorld): ObjectOnCanvas | undefined {
  if ("pause" in asked) {
    hold(asked.pause);
    return undefined;
  }
  return "hitTest" in asked ? things.hitTest(asked.hitTest) : things.getByName(asked.getByName);
}
apply(addEventListener, globalThis, [
  NAMES.world,
  (event: Event) => {
    const said = detailOf && answer(parse(apply(detailOf, event, [])));
    if (said) {
      const told = new CustomEvent(answerOf(NAMES.world), { detail: stringify(said) });
      apply(dispatchEvent, globalThis, [told]);
    }
  },
]);
