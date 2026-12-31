import type { Change, Said, Settings } from "#core/answering.ts";
import type { AskByKind, KindName } from "#core/request-kinds/kind.ts";

export interface AskActs {
  say(change: Change): void;
  tell(words: string): void;
  goOn(): void;
  point(): void;
}
export interface AskView {
  readonly node: HTMLElement;
  readonly more: readonly HTMLElement[];
  readonly field?: HTMLElement;
  readonly hint: string;
  show(said: Said, onPage: Settings): void;
  pick?(index: number): void;
}
export type ViewOfKind<Name extends KindName> = (ask: AskByKind[Name], acts: AskActs) => AskView;
