export function hearOtherPage(act: () => void, signal: AbortSignal): void {
  const { navigation: known } = globalThis as { readonly navigation?: Navigation };
  if (known) {
    known.addEventListener("currententrychange", act, { signal });
  } else {
    addEventListener("popstate", act, { signal });
    addEventListener("hashchange", act, { signal });
  }
}
