import type { OnTheWay } from "../../core/deliver.ts";

type Times = Readonly<Record<string, number>>;

export interface Parted {
  has(batch: string): boolean;
  add(batch: string): void;
  delete(batch: string): void;
}
function tryToWrite(write: () => void): boolean {
  try {
    write();
    return true;
  } catch {
    return false;
  }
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
    tryToWrite(() => localStorage.setItem(key, JSON.stringify(next)));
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

export function onTheWayIn(place: string, patienceMilliseconds: number): OnTheWay {
  const key = `${place} on the way`;

  function read(): Times {
    const now = Date.now();
    const isToCome = (time: number): boolean => time > now && time <= now + patienceMilliseconds;
    try {
      const known: Times = JSON.parse(localStorage.getItem(key) ?? "{}");
      return Object.fromEntries(Object.entries(known).filter(([, time]) => isToCome(time)));
    } catch {
      return {};
    }
  }
  function keep(next: Times): void {
    tryToWrite(() => {
      if (Object.keys(next).length > 0) {
        localStorage.setItem(key, JSON.stringify(next));
      } else {
        localStorage.removeItem(key);
      }
    });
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
