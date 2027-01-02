import { openScreen } from "@melodic-software/design-system";
import { openValuePanel } from "@melodic-software/tuning-panel";
import type { Values } from "@melodic-software/tuning-values/value.ts";

const scale = { kind: "number", group: "", start: 5, now: 5, min: 0, max: 9, step: 1 } as const;
const listOf = (subject: string, label: string): Values => ({
  format: "values",
  version: 1,
  subject,
  values: { [label.toLowerCase()]: { ...scale, label } },
});
const panel = openValuePanel(openScreen({ name: "tuned" }), {
  lists: [listOf("air", "Wind"), listOf("sea", "Waves")],
  changed: () => undefined,
});
Object.assign(globalThis, { panel });
