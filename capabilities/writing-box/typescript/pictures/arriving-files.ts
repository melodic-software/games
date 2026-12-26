interface Places {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly take: (files: readonly File[]) => void;
}

const holdsFiles = ({ dataTransfer }: DragEvent): boolean =>
  [...(dataTransfer?.items ?? [])].some(({ kind }) => kind === "file");

/** Hears of files that are pasted anywhere on the page, or dropped on the box. */
export function hearFiles({ box, field, take }: Places): void {
  document.addEventListener("paste", (event) => {
    const [into] = event.composedPath();
    const isForAnother =
      into !== field && into instanceof Element && into.matches("input, textarea");
    const files = [...(event.clipboardData?.files ?? [])];
    const isMeant = !event.defaultPrevented && !isForAnother && field.checkVisibility();
    if (files.length > 0 && isMeant) {
      event.preventDefault();
      field.focus();
      take(files);
    }
  });
  const showOver = (isOver: boolean): void => {
    box.toggleAttribute("data-over", isOver);
  };
  box.addEventListener("dragover", (event) => {
    if (holdsFiles(event)) {
      event.preventDefault();
      showOver(true);
    }
  });
  box.addEventListener("dragleave", ({ relatedTarget }) => {
    showOver(relatedTarget instanceof Node && box.contains(relatedTarget));
  });
  box.addEventListener("drop", (event) => {
    showOver(false);
    if (holdsFiles(event)) {
      event.preventDefault();
      take([...(event.dataTransfer?.files ?? [])]);
    }
  });
}
