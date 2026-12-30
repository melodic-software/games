import { Refused } from "../core/refused.ts";
import { nameOfTool } from "../core/wire.ts";
import type { Protocol } from "./protocol.ts";

const pieceBytes = 4 * 1024 * 1024;

interface InPage {
  readonly contextId: number;
  readonly id: string;
  readonly bytes: number;
}

/** Reads a file out of the page. The browser hands it over by itself, so the page goes on meanwhile. */
export async function* readFromPage(
  protocol: Protocol,
  { contextId, id, bytes }: InPage,
): AsyncGenerator<Uint8Array> {
  const { result } = await protocol.send<{ result: { objectId?: string } }>("Runtime.evaluate", {
    expression: `${nameOfTool}.contentOf(${JSON.stringify(id)})`,
    contextId,
  });
  const { objectId } = result;
  if (objectId === undefined) {
    throw new Refused("file-unreadable", id);
  }
  const { uuid } = await protocol.send<{ uuid: string }>("IO.resolveBlob", { objectId });
  const handle = `blob:${uuid}`;
  let left = bytes;
  try {
    for (let isOver = false; !isOver; ) {
      const piece = await protocol.send<{
        data: string;
        eof: boolean;
        base64Encoded?: boolean;
      }>("IO.read", { handle, size: pieceBytes });
      const content = Buffer.from(piece.data, piece.base64Encoded ? "base64" : "utf8");
      left -= content.length;
      isOver = piece.eof;
      yield content;
    }
  } finally {
    await Promise.allSettled([
      protocol.send("IO.close", { handle }),
      protocol.send("Runtime.releaseObject", { objectId }),
    ]);
  }
  // Why: a file that was deleted or changed meanwhile ends early, and nothing else says so.
  if (left !== 0) {
    throw new Refused("file-unreadable", id);
  }
}
