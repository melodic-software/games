import type { Names } from "../core/wire.ts";
import { hearPlace } from "./places/hear-place.ts";

declare const NAMES: Names;

// Why: a page can put its own functions in place of these later.
const { addEventListener } = globalThis;
const { apply } = Reflect;
const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")?.get;
const holdWorld = hearPlace();

apply(addEventListener, globalThis, [
  NAMES.world,
  (event: Event) => holdWorld(detailOf !== undefined && apply(detailOf, event, []) === "hold"),
]);
