import type { Attachment } from "../../core/files.ts";
import type { DocumentSession } from "../../core/wire.ts";

export function openFiles({ readFile }: Pick<DocumentSession, "readFile">) {
  const known = new Map<string, File>();

  const fileOf = ({ format, label = "" }: Attachment, content: readonly BlobPart[]): File =>
    new File([...content], label, { type: format });
  async function whole(attachment: Attachment): Promise<File | undefined> {
    const now = known.get(attachment.id);
    if (now && now.size > 0) {
      return now;
    }
    const content = await readFile(attachment.id);
    return content && fileOf(attachment, [content]);
  }
  async function load(attachment: Attachment, arrived: () => void): Promise<void> {
    const file = await whole(attachment);
    if (file) {
      known.set(attachment.id, file);
      arrived();
    }
  }
  return {
    whole,
    remember: (id: string, file: File): void => void known.set(id, file),
    get(attachment: Attachment, arrived: () => void): File {
      const { id, type } = attachment;
      const file = known.get(id) ?? fileOf(attachment, []);
      if (!known.has(id)) {
        known.set(id, file);
        if (type === "Image") {
          load(attachment, arrived).catch(() => undefined);
        }
      }
      return file;
    },
  };
}
export type Files = ReturnType<typeof openFiles>;

export function keepPageWhenFilesDrop(root: ShadowRoot): void {
  for (const type of ["dragover", "drop"]) {
    root.addEventListener(type, (event) => {
      if ((event as DragEvent).dataTransfer?.types.includes("Files")) {
        event.preventDefault();
      }
    });
  }
}
