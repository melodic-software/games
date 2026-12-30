import type { OnTheWay } from "../../core/deliver.ts";

type Times = Readonly<Record<string, number>>;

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
