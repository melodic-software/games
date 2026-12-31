import type { Attachment } from "../../core/files.ts";
import type { DocumentSession } from "../../core/wire.ts";

export function openFiles({ readFile }: Pick<DocumentSession, "readFile">) {
  const known = new Map<string, File>();

  async function load({ id, format }: Attachment, name: string, arrived: () => void) {
    const content = await readFile(id);
    if (content) {
      known.set(id, new File([content], name, { type: format }));
      arrived();
    }
  }
  return {
    remember: (id: string, file: File): void => void known.set(id, file),
    get(attachment: Attachment, arrived: () => void): File {
      const { id, format, "sf:name": name = "" } = attachment;
      const file = known.get(id) ?? new File([], name, { type: format });
      if (!known.has(id)) {
        known.set(id, file);
        if (attachment.type === "Image") {
          load(attachment, name, arrived).catch(() => undefined);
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
