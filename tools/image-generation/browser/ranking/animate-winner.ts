const milliseconds = 240;
const sinkingMilliseconds = 0.6 * milliseconds;
const quickThenSoft = "cubic-bezier(0.2, 0.9, 0.3, 1)";

/** The winner flies to its place in the row of winners, and all others sink away. */
export function settle(
  winner: HTMLElement | undefined,
  others: readonly HTMLElement[],
  place: Element,
): Animation[] {
  const to = place.getBoundingClientRect();
  const isRowSeen = to.height > 0;
  const left = winner && !isRowSeen ? [...others, winner] : others;
  const sinking = left.map((other) =>
    other.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(3%) scale(0.94)" },
      ],
      { duration: sinkingMilliseconds, easing: "ease-out", fill: "forwards" },
    ),
  );
  if (!winner || !isRowSeen) {
    return sinking;
  }
  const from = winner.getBoundingClientRect();
  const right = to.x + to.width / 2 - from.x - from.width / 2;
  const down = to.y + to.height / 2 - from.y - from.height / 2;
  const transform = `translate(${right}px, ${down}px) scale(${to.height / from.height})`;
  return [
    ...sinking,
    winner.animate([{ transform: "none" }, { transform }], {
      duration: milliseconds,
      easing: quickThenSoft,
      fill: "forwards",
    }),
  ];
}
