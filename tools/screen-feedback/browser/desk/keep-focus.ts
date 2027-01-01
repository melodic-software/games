interface Given {
  readonly root: ShadowRoot;
  readonly isLeaving: () => boolean;
  readonly isWriting: () => boolean;
}

export function keepFocus({ root, isLeaving, isWriting }: Given): {
  letGo(): void;
  regain(): void;
} {
  let taken: HTMLTextAreaElement | undefined;
  let isLetGo = false;

  function regain(): void {
    if (isWriting() && !(document.activeElement instanceof HTMLIFrameElement)) {
      taken?.focus();
    }
  }
  root.addEventListener(
    "blur",
    ({ target }) => {
      const isWanted = isLetGo || isLeaving();
      taken = target instanceof HTMLTextAreaElement && !isWanted ? target : undefined;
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
    regain,
    letGo(): void {
      isLetGo = true;
      (root.activeElement as HTMLElement | null)?.blur();
      isLetGo = false;
    },
  };
}
