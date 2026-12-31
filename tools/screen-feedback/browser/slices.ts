import type { PanelSlice, Slice } from "./slice.ts";
import { arrow } from "./slices/arrow/arrow.ts";
import { callouts } from "./slices/callouts/callouts.ts";
import { comments } from "./slices/comments/comments.ts";
import { ellipse } from "./slices/ellipse/ellipse.ts";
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
import { aboutThemes, themes } from "./slices/themes/themes.ts";
import { thread } from "./slices/thread/thread.ts";
import { version } from "./slices/version/version.ts";
import { write } from "./slices/write/write.ts";

export const slicesWith = (
  reader: PanelSlice,
  ...answered: readonly PanelSlice[]
): readonly Slice[] => [
  reader,
  point,
  ellipse,
  arrow,
  pen,
  pause,
  marks,
  takeBack,
  themes,
  settings(aboutTool, aboutThemes),
  aboutTool,
  version,
  comments([write, thread, ...answered, send]),
];

export const slicesWithAgent: readonly Slice[] = [...slicesWith(presence, history), callouts];
