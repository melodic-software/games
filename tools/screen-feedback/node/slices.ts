import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { request } from "../browser/slices/request/request.ts";
import { version } from "../browser/slices/version/version.ts";
import type { SliceCommand } from "./slice-command.ts";
import { type CalloutsRequest, calloutsCommand } from "./slices/callouts/command.ts";
import { type FindRequest, findCommand } from "./slices/find/command.ts";
import {
  requestCommand,
  type ShowRequest,
  type WithdrawRequest,
  withdrawCommand,
} from "./slices/request/command.ts";
import { type ReloadRequest, reloadCommand } from "./slices/version/command.ts";

export type SliceRequest =
  CalloutsRequest | FindRequest | ReloadRequest | ShowRequest | WithdrawRequest;

const all: readonly { readonly command: SliceCommand<SliceRequest>; readonly onlyWith?: Slice }[] =
  [
    { command: requestCommand, onlyWith: request },
    { command: withdrawCommand, onlyWith: request },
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
