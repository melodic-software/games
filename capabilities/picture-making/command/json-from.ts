/** Undefined when the text is no JSON. */
export function jsonFrom(text: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
