import { rootsIn } from "./private.ts";

export type WasPassword = (field: Element) => boolean;

const namesOf = ({ id, attributes }: Element): readonly string[] =>
  [id, attributes.getNamedItem("name")?.value ?? ""].filter(Boolean);

export function watchPasswords(signal: AbortSignal): WasPassword {
  const fields = new Set<Element>();
  const names = new Set<string>();
  function remember(field: Element): void {
    fields.add(field);
    for (const name of namesOf(field)) {
      names.add(name);
    }
  }
  const changes = new MutationObserver((records) => {
    for (const { target, oldValue } of records) {
      if (oldValue?.toLowerCase() === "password") {
        remember(target as Element);
      }
    }
  });
  signal.addEventListener("abort", () => changes.disconnect());
  function look(): void {
    for (const root of rootsIn()) {
      root.querySelectorAll('input[type="password" i]').forEach(remember);
      changes.observe(root, { subtree: true, attributeFilter: ["type"], attributeOldValue: true });
    }
  }
  const whole = { capture: true, passive: true, signal };
  addEventListener("pointerdown", look, whole);
  addEventListener("click", look, whole);
  addEventListener(
    "keydown",
    ({ key }) => {
      const pressesKeyOfPage = key === "Enter" || key === " ";
      if (pressesKeyOfPage) {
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
