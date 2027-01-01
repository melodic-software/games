export const heardPassively: readonly string[] = ["wheel", "touchstart", "touchmove", "touchend"];

export function stopDefault(event: Event): void {
  if (event.cancelable) {
    event.preventDefault();
  }
}
