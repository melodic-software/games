/** Hears an event before all others. A wall at the window may let only a copy of it into the root. */
export function hearFirst<Kind extends keyof WindowEventMap>(
  { root, signal }: { readonly root: ShadowRoot; readonly signal: AbortSignal },
  kind: Kind,
  act: (event: WindowEventMap[Kind]) => void,
): void {
  for (const place of [globalThis, root]) {
    place.addEventListener(kind, act as (event: Event) => void, {
      signal,
      passive: kind === "wheel",
      capture: true,
    });
  }
}
