import type { PanelSlice, Tool } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { comments } from "./slices/comments/comments.ts";
import { ellipse } from "./slices/ellipse/ellipse.ts";
import { marks } from "./slices/marks/marks.ts";
import { pause } from "./slices/pause/pause.ts";
import { pen } from "./slices/pen/pen.ts";
import { point } from "./slices/point/point.ts";
import { send } from "./slices/send/send.ts";
import { settings } from "./slices/settings/settings.ts";
import { takeBack } from "./slices/take-back/take-back.ts";
import { thread } from "./slices/thread/thread.ts";
import { version } from "./slices/version/version.ts";
import { write } from "./slices/write/write.ts";
import { toolKey } from "./tool-key.ts";

export const drawingTools: readonly Tool[] = [point, ellipse, arrow, pen];
export const slicesWith = (
  reader: PanelSlice,
  ...answered: readonly PanelSlice[]
): readonly PanelSlice[] => [
  reader,
  ...drawingTools.map(toolKey),
  pause,
  marks,
  takeBack,
  settings,
  version,
  comments([write, thread, ...answered, send]),
];
