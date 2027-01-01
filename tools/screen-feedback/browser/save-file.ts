import { make } from "@melodic-software/design-system";

interface Picked {
  createWritable(): Promise<WritableStream<Uint8Array<ArrayBuffer>>>;
}
type PickPlace = (wish: { readonly suggestedName: string }) => Promise<Picked>;

const milliseconds = 1000;

function download(name: string, content: Blob): void {
  const address = URL.createObjectURL(content);
  make("a", { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), milliseconds);
}

export async function saveFile(name: string, content: Blob): Promise<boolean> {
  const pickPlace = Reflect.get(globalThis, "showSaveFilePicker") as PickPlace | undefined;
  if (!pickPlace) {
    download(name, content);
    return true;
  }
  try {
    const place = await pickPlace({ suggestedName: name });
    await content.stream().pipeTo(await place.createWritable());
    return true;
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      return false;
    }
    throw error;
  }
}
