const twins: Readonly<Record<string, string>> = {
  "127.0.0.1": "localhost",
  localhost: "127.0.0.1",
};

/** The address, and the same one under the other name of this computer. A browser keeps the two apart. */
export function withTwin(address: string): string[] {
  const twin = new URL(address);
  const other = twins[twin.hostname];
  if (!other) {
    return [address];
  }
  twin.hostname = other;
  return [address, twin.href];
}
