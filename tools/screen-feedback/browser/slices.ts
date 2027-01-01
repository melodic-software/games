import { type PartForAgent, partsForAgent } from "../core/parts-for-agent.ts";
import type { PanelSlice, Slice } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { callouts } from "./slices/callouts/callouts.ts";
import { comments } from "./slices/comments/comments.ts";
import { files } from "./slices/files/files.ts";
import { history } from "./slices/history/history.ts";
import { marks } from "./slices/marks/marks.ts";
import { pageLists } from "./slices/page-lists/page-lists.ts";
import { pageValues } from "./slices/page-values/page-values.ts";
import { pen } from "./slices/pen/pen.ts";
import { aboutTool, aboutToolKey } from "./slices/point/about-tool.ts";
import { point } from "./slices/point/point.ts";
import { presence } from "./slices/presence/presence.ts";
import { request } from "./slices/request/request.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { ellipse, rectangle } from "./slices/shapes/shapes.ts";
import { thread } from "./slices/thread/thread.ts";
import { undo } from "./slices/undo/undo.ts";
import { version } from "./slices/version/version.ts";
import { wholePage } from "./slices/whole-page/whole-page.ts";

export const slicesWith = (
  reader: PanelSlice,
  ...inMenu: readonly PanelSlice[]
): readonly Slice[] => [
  reader,
  point,
  rectangle,
  ellipse,
  arrow,
  pen,
  wholePage,
  marks,
  pageValues,
  pageLists,
  settings([aboutToolKey, undo, ...inMenu]),
  aboutTool,
  version,
  comments([thread, send]),
  files,
];

const forAgent: Readonly<Record<PartForAgent, Slice>> = { request, callouts };

export const slicesWithAgent: readonly Slice[] = [
  ...slicesWith(presence, history),
  ...partsForAgent.map((name) => forAgent[name]),
];
