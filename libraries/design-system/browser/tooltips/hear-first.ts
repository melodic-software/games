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
