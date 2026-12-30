/** Where a paste is heard: the whole page, the root of the box when a paste does not leave it, or only the box beside others. */
export type PasteTarget = Document | ShadowRoot | "box";
interface Places {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly pasteOn: PasteTarget | undefined;
  readonly take: (files: readonly File[]) => void;
}

const holdsFiles = ({ dataTransfer }: DragEvent): boolean =>
  [...(dataTransfer?.items ?? [])].some(({ kind }) => kind === "file");

/** Hears of files that are pasted anywhere in `pasteOn`, or dropped on the box. */
export function hearFiles({ box, field, pasteOn = document, take }: Places): () => void {
  const over = new AbortController();
  const { signal } = over;
  (pasteOn === "box" ? box : pasteOn).addEventListener(
    "paste",
    (heard) => {
      const event = heard as ClipboardEvent;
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
    },
    { signal },
  );
  const showOver = (isOver: boolean): void => {
    box.toggleAttribute("data-over", isOver);
  };
  box.addEventListener(
    "dragover",
    (event) => {
      if (holdsFiles(event)) {
        event.preventDefault();
        showOver(true);
      }
    },
    { signal },
  );
  box.addEventListener(
    "dragleave",
    ({ relatedTarget }) => {
      showOver(relatedTarget instanceof Node && box.contains(relatedTarget));
    },
    { signal },
  );
  box.addEventListener(
    "drop",
    (event) => {
      showOver(false);
      if (holdsFiles(event)) {
        event.preventDefault();
        take([...(event.dataTransfer?.files ?? [])]);
      }
    },
    { signal },
  );
  return () => over.abort();
}
