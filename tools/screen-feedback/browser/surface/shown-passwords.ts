import { rootsIn } from "./hide.ts";

/** Whether a field once hid a password, or has taken the place of one that did. */
export type WasPassword = (field: Element) => boolean;

const namesOf = ({ id, attributes }: Element): readonly string[] =>
  [id, attributes.getNamedItem("name")?.value ?? ""].filter(Boolean);

/**
 * A key that shows a password makes it a field like any other. So this looks at all fields before
 * each press, while they still say what they hold. It has to begin with the page.
 */
export function watchPasswords(): WasPassword {
  const fields = new WeakSet<Element>();
  const names = new Set<string>();
  function look(): void {
    for (const root of rootsIn(document)) {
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
  return (field) => fields.has(field) || namesOf(field).some((name) => names.has(name));
}
