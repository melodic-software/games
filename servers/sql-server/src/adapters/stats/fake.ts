export interface FakeStatsSink {
  readonly metrics: unknown[];
  record(metric: unknown): number;
}

export function createFakeStatsSink(): FakeStatsSink {
  const metrics: unknown[] = [];
  return { metrics, record: (metric: unknown): number => metrics.push(metric) };
}
