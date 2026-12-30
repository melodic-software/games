const inOneCall = 0x8000;

/** Written by hand, because Uint8Array.toBase64 is newer than some browsers of visitors. */
export async function toBase64(content: Blob): Promise<string> {
  const bytes = new Uint8Array(await content.arrayBuffer());
  let letters = "";
  for (let at = 0; at < bytes.length; at += inOneCall) {
    letters += String.fromCharCode(...bytes.subarray(at, at + inOneCall));
  }
  return btoa(letters);
}
export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
