import type { Names } from "../core/wire.ts";
import type { Thing } from "./place.ts";
import { hearPlace } from "./places/hear-place.ts";
import { type AskedOfWorld, answerOf } from "./places/page-world.ts";

declare const NAMES: Names;

const { addEventListener, dispatchEvent, CustomEvent } = globalThis;
const { parse, stringify } = JSON;
const { apply } = Reflect;
const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")?.get;
const { hold, things } = hearPlace();

function answer(asked: AskedOfWorld): Thing | undefined {
  if ("hold" in asked) {
    hold(asked.hold);
    return undefined;
  }
  return "at" in asked ? things.at(asked.at) : things.find(asked.find);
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
