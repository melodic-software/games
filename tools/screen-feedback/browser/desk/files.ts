import type { Attachment } from "../../core/files.ts";
import type { DocumentSession } from "../../core/wire.ts";

export function openFiles({ readFile }: Pick<DocumentSession, "readFile">) {
  const known = new Map<string, File>();
  const waitingFor = new Map<string, Set<() => void>>();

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
  async function load(attachment: Attachment): Promise<void> {
    const { id } = attachment;
    const file = await whole(attachment).catch(() => undefined);
    const waiting = waitingFor.get(id) ?? [];
    waitingFor.delete(id);
    if (file) {
      known.set(id, file);
      for (const arrived of waiting) {
        arrived();
      }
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
          waitingFor.set(id, new Set());
          void load(attachment);
        }
      }
      waitingFor.get(id)?.add(arrived);
      return file;
    },
  };
}
export type Files = ReturnType<typeof openFiles>;

export function takeFilesOn(root: ShadowRoot, take: (files: readonly File[]) => void): void {
  for (const type of ["dragover", "drop", "paste"]) {
    root.addEventListener(type, (event) => {
      const { dataTransfer, clipboardData } = event as Partial<DragEvent & ClipboardEvent>;
      const given = dataTransfer ?? clipboardData;
      if (event.defaultPrevented || !given?.types.includes("Files")) {
        return;
      }
      event.preventDefault();
      if (given.files.length > 0) {
        take([...given.files]);
      }
    });
  }
}
