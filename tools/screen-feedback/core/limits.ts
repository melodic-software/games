export const limits = {
  /** In one text that the person sends. */
  letters: 4000,
  /** On each side of a quote that occurs more than once. */
  wordsAroundQuote: 20,
  /** In one comment or reply. */
  files: 20,
  fileBytes: 25 * 1024 * 1024,
  /** A larger picture shows only its name after the page was loaded again. */
  previewBytes: 5 * 1024 * 1024,
} as const;
