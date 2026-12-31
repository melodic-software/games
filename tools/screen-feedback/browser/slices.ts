import type { PanelSlice, Slice } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { callouts } from "./slices/callouts/callouts.ts";
import { comments } from "./slices/comments/comments.ts";
import { ellipse } from "./slices/ellipse/ellipse.ts";
import { files } from "./slices/files/files.ts";
import { history } from "./slices/history/history.ts";
import { marks } from "./slices/marks/marks.ts";
import { pause } from "./slices/pause/pause.ts";
import { pen } from "./slices/pen/pen.ts";
import { aboutTool } from "./slices/point/about-tool.ts";
import { point } from "./slices/point/point.ts";
import { presence } from "./slices/presence/presence.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { takeBack } from "./slices/take-back/take-back.ts";
import { thread } from "./slices/thread/thread.ts";
import { version } from "./slices/version/version.ts";
import { wholePage } from "./slices/whole-page/whole-page.ts";

export const slicesWith = (
  reader: PanelSlice,
  ...answered: readonly PanelSlice[]
): readonly Slice[] => [
  reader,
  point,
  ellipse,
  arrow,
  pen,
  wholePage,
  pause,
  marks,
  takeBack,
  settings(aboutTool),
  aboutTool,
  version,
  comments([thread, ...answered, send]),
  files,
];

export const slicesWithAgent: readonly Slice[] = [...slicesWith(presence, history), callouts];
