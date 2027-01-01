import type { Placed, Where } from "../core/contracts.ts";
import type { FrameHere, FramesAround } from "../core/frames.ts";
import type { Box } from "../core/shapes.ts";
import { nameOfTool } from "../core/wire.ts";
import type { Protocol, Thrown } from "./protocol.ts";

export interface Part {
  readonly protocol: Protocol;
  readonly root: FrameId;
  readonly tools: Map<number, string>;
  around(): Part | undefined;
}
export interface FrameId {
  readonly id: string;
  readonly parentId?: string;
}
export interface FrameTree {
  readonly frame: FrameId;
  readonly childFrames?: readonly FrameTree[];
}
interface Holder {
  readonly part: Part;
  readonly frame: string;
}

function findIn({ frame, childFrames = [] }: FrameTree, id: string): FrameId | undefined {
  if (frame.id === id) {
    return frame;
  }
  for (const child of childFrames) {
    const found = findIn(child, id);
    if (found) {
      return found;
    }
  }
  return undefined;
}

async function holderOf(part: Part, frame: string): Promise<Holder | undefined> {
  if (frame === part.root.id) {
    const around = part.around();
    const { parentId } = part.root;
    return around && parentId !== undefined ? { part: around, frame: parentId } : undefined;
  }
  const { frameTree } = await part.protocol.send<{ frameTree: FrameTree }>("Page.getFrameTree");
  const parentId = findIn(frameTree, frame)?.parentId;
  if (parentId === undefined) {
    throw new Error("The frame is gone.");
  }
  return { part, frame: parentId };
}

async function ownerOf({ protocol }: Part, frameId: string): Promise<{ backendNodeId: number }> {
  const { backendNodeId } = await protocol.send<{ backendNodeId: number }>("DOM.getFrameOwner", {
    frameId,
  });
  return { backendNodeId };
}

export async function scopeOf(part: Part, frame: string): Promise<FramesAround | undefined> {
  const holder = await holderOf(part, frame);
  if (!holder) {
    return undefined;
  }
  const { protocol, tools } = holder.part;
  const [tool] = [...tools].find(([, place]) => place === holder.frame) ?? [];
  if (tool === undefined) {
    throw new Error("The page around the frame has no tool yet.");
  }
  const { object } = await protocol.send<{ object: { objectId: string } }>("DOM.resolveNode", {
    backendNodeId: (await ownerOf(holder.part, frame)).backendNodeId,
    executionContextId: tool,
  });
  const { objectId } = object;
  const { result, exceptionDetails } = await protocol.send<{
    result: { value: FrameHere };
    exceptionDetails?: Thrown;
  }>("Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: `function () { return ${nameOfTool}.describeFrame(this); }`,
    returnByValue: true,
  });
  await protocol.send("Runtime.releaseObject", { objectId });
  if (exceptionDetails) {
    throw new Error(`The frame cannot be described. ${exceptionDetails.text}`);
  }
  return [result.value, ...((await scopeOf(holder.part, holder.frame)) ?? [])];
}

export async function placedOnPage(
  part: Part,
  frame: string,
  windowWidth: number,
): Promise<Placed> {
  const holder = frame === part.root.id ? part.around() : part;
  if (!holder) {
    return { x: 0, y: 0, scale: 1 };
  }
  const { protocol } = holder;
  const { model } = await protocol.send<{
    model: { content: [number, number, number, number, number, number, number, number] };
  }>("DOM.getBoxModel", await ownerOf(holder, frame));
  const [left, top, right] = model.content;
  const { cssLayoutViewport } = await protocol.send<{ cssLayoutViewport: { clientWidth: number } }>(
    "Page.getLayoutMetrics",
  );
  const outer = await placedOnPage(holder, holder.root.id, cssLayoutViewport.clientWidth);
  return {
    x: outer.x + left * outer.scale,
    y: outer.y + top * outer.scale,
    scale: (outer.scale * (right - left)) / windowWidth,
  };
}
export const whereFrom = (place: Placed, { box, arrow, number }: Where): Where => ({
  box: boxFrom(place, box),
  ...(arrow && { arrow: boxFrom(place, arrow) }),
  ...(number && { number: boxFrom(place, number) }),
});
const boxFrom = ({ x, y, scale }: Placed, box: Box): Box => ({
  x: x + box.x * scale,
  y: y + box.y * scale,
  width: box.width * scale,
  height: box.height * scale,
});
