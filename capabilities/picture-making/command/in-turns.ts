interface Turns<Work, Done> {
  readonly atOnce: number;
  readonly carryOut: (work: Work) => Promise<Done>;
}

/** Answers in the order of the works. When one throws, the others still end first. */
export async function inTurns<Work, Done>(
  works: readonly Work[],
  { atOnce, carryOut }: Turns<Work, Done>,
): Promise<Done[]> {
  const done: Done[] = [];
  const waiting = works.entries();
  const takeTurns = async (): Promise<void> => {
    for (const [place, work] of waiting) {
      done[place] = await carryOut(work);
    }
  };
  const ends = await Promise.allSettled(Array.from({ length: atOnce }, takeTurns));
  const broken = ends.find((end) => end.status === "rejected");
  if (broken) {
    throw broken.reason;
  }
  return done;
}
