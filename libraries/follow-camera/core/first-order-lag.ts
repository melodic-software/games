export interface LagState {
  readonly input: number;
  readonly output: number;
}

export const settledAt = (input: number): LagState => ({ input, output: input });

export function firstOrderLag(
  { input: inputBefore, output }: LagState,
  input: number,
  rate: number,
  seconds: number,
): LagState {
  const exponent = rate * seconds;
  if (exponent === 0) {
    return { input: inputBefore, output };
  }
  const decay = Math.exp(-exponent);
  const rampLag = ((input - inputBefore) * (1 - decay)) / exponent;
  return { input, output: input - rampLag + (output - inputBefore) * decay };
}
