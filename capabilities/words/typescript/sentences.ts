/** Splits words into sentences. What somebody said stays in one piece, also when it has several. */
export function sentencesOf(words: string): string[] {
  const sentences: string[] = [];
  let isInQuotes = false;
  for (const piece of words.split(/(?<=[.!?]"?)\s+/)) {
    const sentence: string = isInQuotes ? `${sentences.pop()} ${piece}` : piece;
    sentences.push(sentence);
    isInQuotes = sentence.split('"').length % 2 === 0;
  }
  return sentences;
}
