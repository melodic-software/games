import { type DBSchema, type IDBPTransaction, openDB } from "idb";

import type { Item } from "../../core/annotation.ts";
import type { Storage } from "../../core/contracts.ts";
import { wholeOf } from "../../core/files.ts";
import type { LogEvent } from "../../core/generated/feedback-log.ts";
import type { NumberedComment, Stored } from "../../core/stored.ts";

interface Rows extends DBSchema {
  readonly events: { readonly key: number; readonly value: LogEvent };
  readonly drafts: {
    readonly key: number;
    readonly value: Item;
    readonly indexes: { readonly id: string };
  };
  readonly comments: { readonly key: number; readonly value: NumberedComment };
  readonly lastRead: { readonly key: string; readonly value: string };
  readonly counters: { readonly key: "writes"; readonly value: number };
  readonly files: {
    readonly key: string;
    readonly value: KeptFile;
    readonly indexes: { readonly since: number };
  };
}
interface KeptFile {
  readonly content: Uint8Array<ArrayBuffer>;
  readonly since: number;
}
const dayMilliseconds = 86_400_000;
type Table = "events" | "drafts" | "comments" | "lastRead" | "counters";
type Writing = IDBPTransaction<Rows, Table[], "readwrite">;
const tables: Table[] = ["events", "drafts", "comments", "lastRead", "counters"];

export async function indexedDbStorage(
  name: string,
  isOver: () => void = () => undefined,
): Promise<Storage & Disposable> {
  const database = await openDB<Rows>(name, 1, {
    upgrade(created) {
      created.createObjectStore("events", { autoIncrement: true });
      created
        .createObjectStore("drafts", { autoIncrement: true })
        .createIndex("id", "id", { unique: true });
      created.createObjectStore("comments", { autoIncrement: true });
      created.createObjectStore("lastRead");
      created.createObjectStore("counters");
      created.createObjectStore("files").createIndex("since", "since");
    },
    blocking() {
      database.close();
      isOver();
    },
    terminated: isOver,
  });
  const channel = new BroadcastChannel(name);
  const { locks } = navigator as { readonly locks?: LockManager };
  let knownWrites = 0;

  async function load(): Promise<Stored> {
    const reading = database.transaction(tables);
    const [events, drafts, numberedComments, comments, times, writes = 0] = await Promise.all([
      reading.objectStore("events").getAll(),
      reading.objectStore("drafts").getAll(),
      reading.objectStore("comments").getAll(),
      reading.objectStore("lastRead").getAllKeys(),
      reading.objectStore("lastRead").getAll(),
      reading.objectStore("counters").get("writes"),
    ]);
    knownWrites = writes;
    const lastRead = Object.fromEntries(comments.map((comment, at) => [comment, times[at] ?? ""]));
    return { events, drafts, numberedComments, lastRead };
  }
  async function withNews<Result>(
    act: (news: Stored | undefined) => Promise<Result>,
  ): Promise<Result> {
    const writes = (await database.get("counters", "writes")) ?? 0;
    return act(writes === knownWrites ? undefined : await load());
  }
  async function write(act: (writing: Writing) => Promise<unknown>): Promise<void> {
    const writing = database.transaction(tables, "readwrite", { durability: "strict" });
    const count = async (): Promise<number> => {
      const counters = writing.objectStore("counters");
      const writes = ((await counters.get("writes")) ?? 0) + 1;
      await counters.put(writes, "writes");
      return writes;
    };
    const [writes] = await Promise.all([count(), act(writing), writing.done]);
    knownWrites = writes;
    channel.postMessage(writes);
  }

  return {
    load,
    append: (events) =>
      write((writing) =>
        Promise.all(events.map((event) => writing.objectStore("events").add(event))),
      ),
    clearLog: () =>
      write((writing) =>
        Promise.all([
          writing.objectStore("events").clear(),
          writing.objectStore("lastRead").clear(),
        ]),
      ),
    keep: (item) =>
      write(async (writing) => {
        const drafts = writing.objectStore("drafts");
        await drafts.put(item, await drafts.index("id").getKey(item.id));
      }),
    drop: (id) =>
      write(async (writing) => {
        const drafts = writing.objectStore("drafts");
        const key = await drafts.index("id").getKey(id);
        await (key !== undefined && drafts.delete(key));
      }),
    giveNumber: (numbered) => write((writing) => writing.objectStore("comments").add(numbered)),
    keepLastRead: (comment, time) =>
      write((writing) => writing.objectStore("lastRead").put(time, comment)),
    async keepFile({ id, content }) {
      const file = { content: await wholeOf(content), since: Date.now() };
      const writing = database.transaction("files", "readwrite", { durability: "strict" });
      await Promise.all([writing.store.put(file, id), writing.done]);
    },
    async readFile(id, mostBytes = Number.POSITIVE_INFINITY) {
      const { content } = (await database.get("files", id)) ?? {};
      return content && content.length <= mostBytes ? content : undefined;
    },
    async keepOnlyFiles(named) {
      const writing = database.transaction("files", "readwrite");
      const old = IDBKeyRange.upperBound(Date.now() - dayMilliseconds);
      const ids = await writing.store.index("since").getAllKeys(old);
      const dropped = ids.filter((id) => !named.has(id)).map((id) => writing.store.delete(id));
      await Promise.all([...dropped, writing.done]);
    },
    sharing: {
      turn: (act) => (locks ? locks.request(name, () => withNews(act)) : withNews(act)),
      onNews(hear) {
        channel.onmessage = hear;
      },
    },
    [Symbol.dispose]() {
      channel.close();
      database.close();
    },
  };
}
