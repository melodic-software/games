const ask = (event: Event): void => event.preventDefault();

export function warnOfLoss(): (isAtRisk: boolean) => void {
  let isAsking = false;
  return (isAtRisk) => {
    if (isAtRisk !== isAsking) {
      isAsking = isAtRisk;
      (isAsking ? addEventListener : removeEventListener)("beforeunload", ask);
    }
  };
}
