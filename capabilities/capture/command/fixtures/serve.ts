import { once } from "node:events";
import { readFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript" };

export async function serveFixtures(): Promise<{ address: string; close(): void }> {
  const server = http.createServer(async (request, response) => {
    const name = path.basename(new URL(request.url ?? "/", "http://localhost").pathname);
    const content = await readFile(path.join(import.meta.dirname, name)).catch(() => undefined);
    response
      .writeHead(content ? 200 : 404, {
        "content-type": CONTENT_TYPES[path.extname(name)] ?? "text/plain",
      })
      .end(content ?? "Not found");
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  return { address: `http://localhost:${(server.address() as AddressInfo).port}`, close };
}
