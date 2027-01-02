const endingsWithoutType = [".avif", ".heic", ".heif", ".jxl", ".tif", ".tiff"] as const;
export const pickedPictures = ["image/*", ...endingsWithoutType].join(",");

export function isPicture({ name, type, size }: File): boolean {
  const ending = name.slice(name.lastIndexOf(".")).toLowerCase();
  const isKnown = type === "" && endingsWithoutType.some((one) => one === ending);
  return size > 0 && (isKnown || type.startsWith("image/"));
}

const bytesBeforeFrames = 65_536;
const signsOfMovement: Readonly<Record<string, string>> = {
  "image/avif": "ftypavis",
  "image/gif": "NETSCAPE2.0",
  "image/png": "acTL",
  "image/webp": "ANIM",
};
export async function isMoving(file: File): Promise<boolean> {
  const sign = signsOfMovement[file.type];
  return sign !== undefined && (await file.slice(0, bytesBeforeFrames).text()).includes(sign);
}
