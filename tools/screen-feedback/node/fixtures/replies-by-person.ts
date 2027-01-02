import type { IncomingMessage, ServerResponse } from "node:http";

import type { DeliveredReply } from "../../core/annotation.ts";

interface Said {
  readonly reply: DeliveredReply;
  readonly isForAll: boolean;
}

export function repliesByPerson() {
  const senders = new Map<string, string>();
  const said: Said[] = [];
  const streams = new Map<ServerResponse, string>();
  function tell(stream: ServerResponse, { reply, isForAll }: Said): void {
    if (isForAll || senders.get(reply.inReplyTo) === streams.get(stream)) {
      stream.write(`data: ${JSON.stringify(reply)}\n\n`);
    }
  }
  return {
    sentBy: (person: string, id: string) => void senders.set(id, person),
    readers: () => new Set(streams.values()).size,
    open(person: string, request: IncomingMessage, stream: ServerResponse): void {
      stream.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      stream.write("retry: 100\n\n");
      streams.set(stream, person);
      request.on("close", () => streams.delete(stream));
      for (const one of said) {
        tell(stream, one);
      }
    },
    say(reply: DeliveredReply, isForAll = false): void {
      const one = { reply, isForAll };
      said.push(one);
      for (const stream of streams.keys()) {
        tell(stream, one);
      }
    },
  };
}
export type RepliesByPerson = ReturnType<typeof repliesByPerson>;
