export const limits = {
  /** In one text that the person sends. */
  letters: 4000,
  /** Kept of what the person did in one tab. */
  actions: 50,
  /** On each side of a quote that occurs more than once. */
  wordsAroundQuote: 20,
} as const;
