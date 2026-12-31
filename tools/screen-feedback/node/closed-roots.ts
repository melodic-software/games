import { nameOfTool } from "../core/wire.ts";
import type { Part } from "./frames.ts";

interface NodeInPage {
  readonly backendNodeId: number;
  readonly shadowRootType?: string;
  readonly frameId?: string;
  readonly children?: readonly NodeInPage[];
  readonly shadowRoots?: readonly NodeInPage[];
  readonly contentDocument?: NodeInPage;
}
interface ClosedRoot {
  readonly id: number;
  readonly frame: string;
}

const closedIn = (node: NodeInPage, frame: string): ClosedRoot[] => [
  ...(node.shadowRootType === "closed" ? [{ id: node.backendNodeId, frame }] : []),
  ...[...(node.children ?? []), ...(node.shadowRoots ?? [])].flatMap((one) => closedIn(one, frame)),
  ...(node.contentDocument ? closedIn(node.contentDocument, node.frameId ?? frame) : []),
];

/** Hands the tool in each document the shadow roots that the page keeps closed. No script finds them. */
export async function handOverClosedRoots({ protocol, root, tools }: Part): Promise<void> {
  const { root: document } = await protocol.send<{ root: NodeInPage }>("DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  // Why: otherwise the browser goes on telling every change of the page.
  await protocol.send("DOM.disable");
  await Promise.all(
    closedIn(document, root.id).map(async ({ id, frame }) => {
      const [executionContextId] = [...tools].find(([, place]) => place === frame) ?? [];
      const { object } = await protocol.send<{ object: { objectId: string } }>("DOM.resolveNode", {
        backendNodeId: id,
        executionContextId,
      });
      await protocol.send("Runtime.callFunctionOn", {
        objectId: object.objectId,
        functionDeclaration: `function () { ${nameOfTool}.addClosedRoot(this); }`,
      });
    }),
  );
}
