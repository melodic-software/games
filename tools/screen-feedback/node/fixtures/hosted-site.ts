import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

import { bundle } from "../bundle.ts";
import { pages } from "./pages.ts";
import { type SmallService, smallService } from "./small-service.ts";

const scriptOfTool = bundle("hosted.ts");
export const goodTag =
  '<script src="/screen-feedback.js" data-repository="example/app" data-target="12" data-version="3f2a91c"></script>';

export interface HostedSite {
  readonly address: string;
  readonly service: SmallService;
}
/** Invented pages with the script tag, and the service that takes their comments, on this computer. */
export async function serveHosted(
  cleanUp: AsyncDisposableStack,
  tag = goodTag,
): Promise<HostedSite> {
  const service = smallService();
  const script = await scriptOfTool;
  const server = createServer(async (request, response) => {
    if (request.method === "POST" && request.url === "/v1/intake") {
      const answer = service.answer(await text(request));
      if (answer) {
        response.writeHead(answer.status, answer.headers).end(answer.body);
      } else {
        request.socket.destroy();
      }
      return;
    }
    if (request.url === "/screen-feedback.js") {
      response.writeHead(200, { "content-type": "text/javascript" }).end(script);
      return;
    }
    const page = pages[request.url ?? ""];
    response
      .writeHead(page ? 200 : 404, { "content-type": "text/html" })
      .end(page?.replace("<title>", `${tag}<title>`));
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => {
    server.close();
    server.closeAllConnections();
  });
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, service };
}
