const thousand = 1024;

export function writtenSize(bytes: number): string {
  const kilobytes = bytes / thousand;
  const [size, unit] = kilobytes < thousand ? [kilobytes, "KB"] : [kilobytes / thousand, "MB"];
  return `${Math.floor(size * 10) / 10} ${unit}`;
}
