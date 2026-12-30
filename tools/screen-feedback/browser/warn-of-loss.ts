const ask = (event: Event): void => event.preventDefault();

/** The browser itself asks before the page closes, for as long as something would be lost with it. */
export function warnOfLoss(): (isAtRisk: boolean) => void {
  let isAsking = false;
  return (isAtRisk) => {
    if (isAtRisk !== isAsking) {
      isAsking = isAtRisk;
      // Why: a page with such a listener loads slower when the person goes back to it.
      (isAsking ? addEventListener : removeEventListener)("beforeunload", ask);
    }
  };
}
