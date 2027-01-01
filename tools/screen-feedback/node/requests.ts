import type { NewAgentReply, Some } from "../core/annotation.ts";
import type { Layer } from "../core/settings.ts";
import type { SliceRequest } from "./slices.ts";

export type Said = NewAgentReply;

export type SessionRequest =
  | { readonly word: "open"; readonly url: string; readonly attach?: string }
  | { readonly word: "listen"; readonly seconds?: number }
  | { readonly word: "ack"; readonly batch: string }
  | { readonly word: "progress"; readonly text: string }
  | { readonly word: "reply"; readonly replies: Some<Said> }
  | { readonly word: "comments"; readonly comment?: string }
  | { readonly word: "settings"; readonly name?: string }
  | { readonly word: "set"; readonly name: string; readonly value?: unknown; readonly scope: Layer }
  | { readonly word: "export"; readonly output: string }
  | { readonly word: "import"; readonly from: string }
  | { readonly word: "watch" }
  | { readonly word: "clear" }
  | { readonly word: "close" };
export type Request = (SessionRequest | SliceRequest) & { readonly agent?: string };
export interface ListSessions {
  readonly word: "sessions";
}
