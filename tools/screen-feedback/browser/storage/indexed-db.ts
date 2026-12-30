import { type DBSchema, type IDBPTransaction, openDB } from "idb";

import type { NumberedComment, Storage, Stored } from "../../core/contracts.ts";
import { wholeOf } from "../../core/files.ts";
import type { Comment, Fact, Reply } from "../../core/generated/feedback-log.ts";

interface Rows extends DBSchema {
  readonly facts: { readonly key: number; readonly value: Fact };
  readonly unsent: {
    readonly key: number;
    readonly value: Comment | Reply;
    readonly indexes: { readonly id: string };
  };
  readonly comments: { readonly key: number; readonly value: NumberedComment };
  readonly counters: { readonly key: "writes"; readonly value: number };
  readonly files: {
    readonly key: string;
    readonly value: KeptFile;
    readonly indexes: { readonly since: number };
  };
}
// Why: WebKit stores no Blob in a private window.
interface KeptFile {
  readonly content: Uint8Array<ArrayBuffer>;
  readonly since: number;
}
const dayMilliseconds = 86_400_000;
type Table = "facts" | "unsent" | "comments" | "counters";
type Writing = IDBPTransaction<Rows, Table[], "readwrite">;
const tables: Table[] = ["facts", "unsent", "comments", "counters"];

/**
 * In the browser of the person. All windows with one name share it, and it outlives them. It is over
 * when the page or the browser deletes it, and from then on every call fails.
 */
export async function indexedDbStorage(
  name: string,
  isOver: () => void = () => undefined,
): Promise<Storage & Disposable> {
  const database = await openDB<Rows>(name, 1, {
    upgrade(created) {
      created.createObjectStore("facts", { autoIncrement: true });
      created
        .createObjectStore("unsent", { autoIncrement: true })
        .createIndex("id", "id", { unique: true });
      created.createObjectStore("comments", { autoIncrement: true });
      created.createObjectStore("counters");
      created.createObjectStore("files").createIndex("since", "since");
    },
    // Why: whoever deletes it waits until every window has closed it, and a page would stand still.
    blocking() {
      database.close();
      isOver();
    },
    terminated: isOver,
  });
  const channel = new BroadcastChannel(name);
  // Why: only a page with a secure address has locks. Without them each window sees only what it did itself, and nothing is lost.
  const { locks } = navigator as { readonly locks?: LockManager };
  let knownWrites = 0;

  async function load(): Promise<Stored> {
    const reading = database.transaction(tables);
    const [facts, unsent, numberedComments, writes = 0] = await Promise.all([
      reading.objectStore("facts").getAll(),
      reading.objectStore("unsent").getAll(),
      reading.objectStore("comments").getAll(),
      reading.objectStore("counters").get("writes"),
    ]);
    knownWrites = writes;
    return { facts, unsent, numberedComments };
  }
  async function write(act: (writing: Writing) => Promise<unknown>): Promise<void> {
    const writing = database.transaction(tables, "readwrite", { durability: "strict" });
    const count = async (): Promise<number> => {
      const counters = writing.objectStore("counters");
      const writes = ((await counters.get("writes")) ?? 0) + 1;
      await counters.put(writes, "writes");
      return writes;
    };
    // Why: only when the transaction is done is it safe on the disk.
    const [writes] = await Promise.all([count(), act(writing), writing.done]);
    knownWrites = writes;
    channel.postMessage(writes);
  }

  return {
    load,
    append: (facts) =>
      write((writing) => Promise.all(facts.map((fact) => writing.objectStore("facts").add(fact)))),
    keep: (item) =>
      write(async (writing) => {
        const unsent = writing.objectStore("unsent");
        // Why: an item that changes keeps its place among the others.
        await unsent.put(item, await unsent.index("id").getKey(item.id));
      }),
    drop: (id) =>
      write(async (writing) => {
        const unsent = writing.objectStore("unsent");
        const key = await unsent.index("id").getKey(id);
        await (key !== undefined && unsent.delete(key));
      }),
    giveNumber: (numbered) => write((writing) => writing.objectStore("comments").add(numbered)),
    async keepFile({ id, content }) {
      const file = { content: await wholeOf(content), since: Date.now() };
      const writing = database.transaction("files", "readwrite", { durability: "strict" });
      await Promise.all([writing.store.put(file, id), writing.done]);
    },
    async readFile(id, mostBytes) {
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
    ...(locks && {
      sharing: {
        turn: (act) =>
          locks.request(name, async () => {
            const writes = (await database.get("counters", "writes")) ?? 0;
            return act(writes === knownWrites ? undefined : await load());
          }),
        onNews(hear) {
          channel.onmessage = hear;
        },
      },
    }),
    [Symbol.dispose]() {
      channel.close();
      database.close();
    },
  };
}
