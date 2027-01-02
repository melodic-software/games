import type { Change, Said, Settings } from "#core/answering.ts";
import type { KindName, QuestionByKind } from "#core/request-kinds/kind.ts";

export interface QuestionActs {
  say(change: Change): void;
  tell(words: string): void;
  goOn(): void;
  point(): void;
}
export interface QuestionView {
  readonly node: HTMLElement;
  readonly more: readonly HTMLElement[];
  readonly field?: HTMLElement;
  readonly hint: string;
  asksForWords?(): boolean;
  show(said: Said, onPage: Settings): void;
  pick?(index: number): void;
}
export type ViewOfKind<Name extends KindName> = (
  question: QuestionByKind[Name],
  acts: QuestionActs,
) => QuestionView;
