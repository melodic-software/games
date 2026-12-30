import type { OnTheWay } from "../../core/deliver.ts";

type Times = Readonly<Record<string, number>>;

/** Batches whose words went alone, because their page was being left, so that the pictures follow. */
export interface Parted {
  has(batch: string): boolean;
  add(batch: string): void;
  delete(batch: string): void;
}
export function partedIn(place: string): Parted {
  const key = `${place} without pictures`;
  const here = new Set<string>();

  function read(): readonly string[] {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]");
    } catch {
      return [];
    }
  }
  function keep(next: readonly string[]): void {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Why: without storage no later page has these pictures.
    }
  }
  return {
    has: (batch) => here.has(batch) || read().includes(batch),
    add(batch) {
      here.add(batch);
      keep([...new Set([...read(), batch])]);
    },
    delete(batch) {
      here.delete(batch);
      keep(read().filter((one) => one !== batch));
    },
  };
}

/** Kept where all windows of this browser look. A browser that refuses storage has no other window with these comments. */
export function onTheWayIn(place: string, patienceMilliseconds: number): OnTheWay {
  const key = `${place} on the way`;

  function read(): Times {
    const now = Date.now();
    // Why: after the clock was set back, a time could be years away.
    const isToCome = (time: number): boolean => time > now && time <= now + patienceMilliseconds;
    try {
      const known: Times = JSON.parse(localStorage.getItem(key) ?? "{}");
      return Object.fromEntries(Object.entries(known).filter(([, time]) => isToCome(time)));
    } catch {
      return {};
    }
  }
  function keep(next: Times): void {
    try {
      if (Object.keys(next).length > 0) {
        localStorage.setItem(key, JSON.stringify(next));
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      // Why: a comment goes out also where nothing can be noted.
    }
  }
  return {
    until: (batch) => read()[batch],
    begin: (batch) => keep({ ...read(), [batch]: Date.now() + patienceMilliseconds }),
    end(batch) {
      const { [batch]: _ended, ...others } = read();
      keep(others);
    },
  };
}
