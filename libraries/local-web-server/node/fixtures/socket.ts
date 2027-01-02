import { once } from "node:events";
import { request } from "node:http";
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import type { Duplex } from "node:stream";

/** A program that answers each page that reaches it with what it was sent, and counts who is there. */
export async function openEcho(cleanUp: AsyncDisposableStack) {
  const joined = new Set<Socket>();
  const heard: string[] = [];
  const program = createServer((socket) => {
    joined.add(socket);
    socket.once("close", () => joined.delete(socket));
    socket.on("error", () => undefined);
    socket.once("data", (head) => {
      heard.push(String(head));
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nupgrade: echo\r\nconnection: upgrade\r\n\r\n",
      );
      socket.pipe(socket);
    });
  }).listen(0, "127.0.0.1");
  await once(program, "listening");
  cleanUp.defer(() => {
    for (const socket of joined) {
      socket.destroy();
    }
    program.close();
  });
  const { port } = program.address() as AddressInfo;
  return {
    heard,
    count: (): number => joined.size,
    async reach(): Promise<Socket> {
      const socket = connect(port, "127.0.0.1");
      await once(socket, "connect");
      return socket;
    },
  };
}

const patienceMilliseconds = 10_000;

/** What a page gets that asks for a socket: the socket, or the status of the refusal. */
export function askForSocket(
  address: string,
  path: string,
  origin = new URL(address).origin,
): Promise<Duplex | number | undefined> {
  const { hostname, host, port } = new URL(address);
  const headers = { host, connection: "upgrade", upgrade: "echo", origin };
  const at = hostname.endsWith(".localhost") ? "127.0.0.1" : hostname;
  return new Promise((resolve, reject) => {
    const asked = request({ hostname: at, port, path, headers, timeout: patienceMilliseconds });
    asked
      .once("upgrade", (_response, socket, head) => {
        socket.unshift(head);
        resolve(socket);
      })
      .once("response", ({ statusCode }) => resolve(statusCode))
      .once("timeout", () => asked.destroy(new Error(`${path} was not answered.`)))
      .once("error", reject)
      .end();
  });
}
