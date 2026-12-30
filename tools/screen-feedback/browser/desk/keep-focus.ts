interface Given {
  readonly root: ShadowRoot;
  readonly isLeaving: () => boolean;
  readonly isWriting: () => boolean;
}

/** A page that takes the focus by a script would get the next words of the person, so it comes back while they write. */
export function keepFocus({ root, isLeaving, isWriting }: Given): { letGo(): void } {
  let taken: HTMLTextAreaElement | undefined;
  let isLetGo = false;

  function regain(): void {
    // Why: nothing tells a click into a frame from a script that moved the focus there.
    if (isWriting() && !(document.activeElement instanceof HTMLIFrameElement)) {
      taken?.focus();
    }
  }
  root.addEventListener(
    "blur",
    ({ target }) => {
      const isWanted = isLetGo || isLeaving();
      taken = target instanceof HTMLTextAreaElement && !isWanted ? target : undefined;
      // Why: where the focus goes is known only afterwards. For a click into a frame, and for a dialog that opens, only later still.
      queueMicrotask(() => document.activeElement !== document.body && regain());
      setTimeout(regain);
    },
    true,
  );
  root.addEventListener(
    "focus",
    () => {
      taken = undefined;
    },
    true,
  );
  return {
    letGo(): void {
      isLetGo = true;
      (root.activeElement as HTMLElement | null)?.blur();
      isLetGo = false;
    },
  };
}
