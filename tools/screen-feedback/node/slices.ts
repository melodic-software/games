import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { version } from "../browser/slices/version/version.ts";
import type { SliceCommand } from "./slice-command.ts";
import { type CalloutsRequest, calloutsCommand } from "./slices/callouts/command.ts";
import { type FindRequest, findCommand } from "./slices/find/command.ts";
import { type ReloadRequest, reloadCommand } from "./slices/version/command.ts";

export type SliceRequest = CalloutsRequest | FindRequest | ReloadRequest;

const all: readonly { readonly command: SliceCommand<SliceRequest>; readonly onlyWith?: Slice }[] =
  [
    { command: findCommand },
    { command: calloutsCommand, onlyWith: callouts },
    { command: reloadCommand, onlyWith: version },
  ];

export const commandsWith = (
  slices: readonly Slice[],
): ReadonlyMap<string, SliceCommand<SliceRequest>> =>
  new Map(
    all
      .filter(({ onlyWith }) => onlyWith === undefined || slices.includes(onlyWith))
      .map(({ command }) => [command.word, command]),
  );
