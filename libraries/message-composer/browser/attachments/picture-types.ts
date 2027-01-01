const typeOfEnding: Readonly<Record<string, string>> = {
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  jxl: "image/jxl",
  tif: "image/tiff",
  tiff: "image/tiff",
};
export const pickedPictures = [
  "image/*",
  ...Object.keys(typeOfEnding).map((end) => `.${end}`),
].join(",");

/** Nothing, when the file is no picture. */
export function asPicture(file: File): File | undefined {
  const { name, type, size, lastModified } = file;
  const known = type || (typeOfEnding[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "");
  if (size === 0 || !known.startsWith("image/")) {
    return undefined;
  }
  return type ? file : new File([file], name, { type: known, lastModified });
}
