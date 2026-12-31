import { rootsIn } from "./private.ts";

/** Whether a field once hid a password, or has taken the place of one that did. */
export type WasPassword = (field: Element) => boolean;

const namesOf = ({ id, attributes }: Element): readonly string[] =>
  [id, attributes.getNamedItem("name")?.value ?? ""].filter(Boolean);

/**
 * A key that shows a password makes it a field like any other, or puts one in its place that has the
 * same name or the same value. So this looks at all fields before each press, while they still say
 * what they hold. It has to begin with the page.
 */
export function watchPasswords(): WasPassword {
  const fields = new Set<Element>();
  const names = new Set<string>();
  function look(): void {
    for (const root of rootsIn()) {
      for (const field of root.querySelectorAll('input[type="password" i]')) {
        fields.add(field);
        for (const name of namesOf(field)) {
          names.add(name);
        }
      }
    }
  }
  const whole = { capture: true, passive: true };
  addEventListener("pointerdown", look, whole);
  // Why: a screen reader presses without a pointer.
  addEventListener("click", look, whole);
  addEventListener(
    "keydown",
    ({ key }) => {
      // Why: only these two press a key of the page, and people type many others.
      if (key === "Enter" || key === " ") {
        look();
      }
    },
    whole,
  );
  look();
  const holds = (value: unknown): boolean =>
    value !== "" && [...fields].some((one) => (one as HTMLInputElement).value === value);
  return (field) =>
    fields.has(field) ||
    namesOf(field).some((name) => names.has(name)) ||
    (field instanceof HTMLInputElement && holds(field.value));
}
