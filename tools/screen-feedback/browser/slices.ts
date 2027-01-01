import type { PanelSlice, Slice } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { callouts } from "./slices/callouts/callouts.ts";
import { comments } from "./slices/comments/comments.ts";
import { copy } from "./slices/copy/copy.ts";
import { files } from "./slices/files/files.ts";
import { history } from "./slices/history/history.ts";
import { layout } from "./slices/layout/layout.ts";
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
import { themes, themesKey } from "./slices/themes/themes.ts";
import { thread } from "./slices/thread/thread.ts";
import { undo } from "./slices/undo/undo.ts";
import { version } from "./slices/version/version.ts";
import { wholePage } from "./slices/whole-page/whole-page.ts";

const slicesAround = ({
  inList,
  inMenu,
}: Readonly<Record<"inList" | "inMenu", readonly PanelSlice[]>>): readonly Slice[] => [
  point,
  rectangle,
  ellipse,
  arrow,
  pen,
  wholePage,
  marks,
  pageValues,
  pageLists,
  themes,
  settings([themesKey, layout, copy, aboutToolKey, undo, ...inMenu]),
  aboutTool,
  comments([thread, ...inList]),
  files,
  request,
  callouts,
];
export const slicesWith = (
  reader: PanelSlice,
  ...inMenu: readonly PanelSlice[]
): readonly Slice[] => [reader, ...slicesAround({ inList: [send], inMenu })];

export const slicesWithoutReader = slicesAround({ inList: [], inMenu: [] });

export const slicesWithAgent: readonly Slice[] = [version, ...slicesWith(presence, history)];
