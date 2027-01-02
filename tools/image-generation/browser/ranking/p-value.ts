/**
 * How often luck alone would give some generator this many first places, from 0 to 1.
 * Each entry of fields lists the generators that took part in one set.
 */
export function shareByLuck(
  fields: readonly (readonly string[])[],
  mostFirsts: number,
  random: () => number,
): number {
  const tries = 5000;
  let reached = 0;
  for (let i = 0; i < tries; i += 1) {
    const firsts = new Map<string, number>();
    for (const generators of fields) {
      const winner = generators[Math.floor(random() * generators.length)] ?? "";
      firsts.set(winner, (firsts.get(winner) ?? 0) + 1);
    }
    reached += Math.max(0, ...firsts.values()) >= mostFirsts ? 1 : 0;
  }
  // The real result counts as one more try. Without it the share comes out too small, and can be 0: https://arxiv.org/abs/1603.05766
  return (reached + 1) / (tries + 1);
}
