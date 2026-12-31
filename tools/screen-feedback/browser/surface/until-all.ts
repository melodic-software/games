const everything = { subtree: true, childList: true, attributes: true, characterData: true };

export function untilAll<Found>(
  look: () => readonly (Found | null)[],
  patience: number,
): Promise<readonly (Found | null)[]> {
  return new Promise((resolve) => {
    const isOver = AbortSignal.timeout(patience);
    let willLook = false;
    const changes = new MutationObserver(() => {
      if (!willLook) {
        willLook = true;
        requestAnimationFrame(lookAgain);
      }
    });
    function lookAgain(): void {
      willLook = false;
      const found = look();
      if (isOver.aborted || found.every((one) => one !== null)) {
        changes.disconnect();
        resolve(found);
      }
    }
    changes.observe(document, everything);
    isOver.addEventListener("abort", lookAgain, { once: true });
    lookAgain();
  });
}
