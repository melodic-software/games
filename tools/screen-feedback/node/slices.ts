import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { request } from "../browser/slices/request/request.ts";
import { version } from "../browser/slices/version/version.ts";
import type { SliceCommand } from "./slice-command.ts";
import { type CalloutsRequest, calloutsCommand } from "./slices/callouts/command.ts";
import {
  requestCommand,
  type ShowRequest,
  type WithdrawRequest,
  withdrawCommand,
} from "./slices/request/command.ts";
import { type ReloadRequest, reloadCommand } from "./slices/version/command.ts";

export type SliceRequest = CalloutsRequest | ReloadRequest | ShowRequest | WithdrawRequest;

const all: readonly (readonly [Slice, SliceCommand<SliceRequest>])[] = [
  [request, requestCommand],
  [request, withdrawCommand],
  [callouts, calloutsCommand],
  [version, reloadCommand],
];

export const commandsWith = (
  slices: readonly Slice[],
): ReadonlyMap<string, SliceCommand<SliceRequest>> =>
  new Map(
    all.filter(([slice]) => slices.includes(slice)).map(([, command]) => [command.word, command]),
  );
