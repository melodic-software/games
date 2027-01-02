export function atMostEvery(milliseconds: number, act: () => void): () => void {
  let isResting = false;
  let isWanted = false;
  return function run() {
    if (isResting) {
      isWanted = true;
      return;
    }
    isResting = true;
    setTimeout(() => {
      isResting = false;
      if (isWanted) {
        isWanted = false;
        run();
      }
    }, milliseconds);
    act();
  };
}
