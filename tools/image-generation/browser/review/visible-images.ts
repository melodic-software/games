interface Round {
  readonly letters: readonly string[];
  readonly chosen: string | undefined;
  readonly rival: string | undefined;
  readonly best: string | undefined;
  readonly count: number;
  readonly isHonoring: boolean;
}

export function lettersOnTable(round: Round): readonly string[] {
  const { letters, chosen, rival, best, count, isHonoring } = round;
  if (isHonoring && best) {
    return [best];
  }
  if (count >= letters.length) {
    return letters;
  }
  const wanted = [chosen ?? best ?? letters[0], count > 1 ? rival : undefined];
  return letters.filter((letter) => wanted.includes(letter));
}
