import { asNew } from "../../core/annotation.ts";
import {
  hasMark,
  isWorthKeeping,
  isWorthSending,
  type Mark,
  withMark,
  withMarkChanged,
  withMarksOf,
  withoutLastMark,
} from "../../core/compose.ts";
import type { FrameMark, MovedMark, Where } from "../../core/contracts.ts";
import { contentOf, type Edit } from "../../core/edit.ts";
import type { Comment, Reply, Target } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import { type Draft, type Drafts, isAboutPage } from "../slice.ts";
import { word } from "../strings.ts";

interface Given {
  readonly session: DocumentSession;
  readonly kept: (id: string) => Comment | Reply | undefined;
  readonly sent: (item: Comment | Reply) => Comment | Reply | undefined;
  readonly isLost: () => boolean;
  readonly explain: (error: unknown) => string;
  readonly changed: () => void;
}
interface OwnDrafts extends Drafts {
  mark(made: FrameMark): void;
  moved(moved: MovedMark): boolean;
  isWanted(item: Comment | Reply): boolean;
  adopt(edit: Edit): void;
  resume(writing: Edit): Comment | Reply | undefined;
  follow(): void;
  bringBack(): void;
  leftBehind(): LeftBehind;
}

const targetsOf = (item: Comment | Reply): readonly Target[] =>
  item.motivation === "commenting" ? item.target : [];

interface Step {
  readonly item: Comment | Reply;
  readonly before: Comment | Reply | undefined;
  readonly sentThen: string | undefined;
}

export function openDrafts({ session, kept, sent, isLost, explain, changed }: Given): OwnDrafts {
  const unsaved = new Map<string, Comment | Reply>();
  const storedAs = new Map<string, string>();
  const copies = new Set<string>();
  let draft: Draft | undefined;
  let lastClosed: Draft | undefined;
  let toShow: Draft | undefined;
  let sentBefore: string | undefined;
  let saving: Promise<void> | undefined;
  let failed: ReadonlySet<string> = new Set();
  let isJoiningNext = false;
  let told = 0;
  const lastWhere = new Map<string, Where>();
  const added = new Set<string>();
  const deleted = new Set<string>();
  const deletions = new Map<string, Promise<void>>();
  let steps: readonly Step[] = [];
  let timesBegun = 0;

  const isWanted = (item: Comment | Reply): boolean =>
    !deleted.has(item.id) && (isWorthKeeping(item) || (added.has(item.id) && isWorthSending(item)));
  const isChanged = (item: Comment | Reply): boolean => contentOf(item) !== storedAs.get(item.id);
  function editOf(item: Comment | Reply): Edit {
    const basedOn = storedAs.get(item.id);
    return { item, ...(basedOn !== undefined && { basedOn }) };
  }
  function learnFrom({ item, basedOn }: Edit): void {
    if (basedOn !== undefined) {
      storedAs.set(item.id, basedOn);
    }
  }
  function learnIfAdded(unsent: Comment | Reply | undefined): void {
    if (unsent && !isWorthKeeping(unsent)) {
      added.add(unsent.id);
    }
  }
  function tellUnsaved(): void {
    const closed = [...unsaved.values()].filter(({ id }) => id !== draft?.item.id);
    if (closed.length + told > 0) {
      told = closed.length;
      session.setUnsaved(closed.map(editOf));
    }
  }
  function set(next: Draft | undefined): void {
    if (next?.item.id !== draft?.item.id) {
      isJoiningNext = false;
      sentBefore = next && contentOf(sent(next.item));
    }
    if (toShow?.item.id === next?.item.id) {
      toShow = undefined;
    }
    draft = next;
    tellUnsaved();
    session.setWriting(next && editOf(next.item));
    changed();
  }

  async function saveAll(): Promise<void> {
    const refused = new Set<Comment | Reply>();
    const next = (): Comment | Reply | undefined =>
      [...unsaved.values()].find((item) => !refused.has(item));
    for (let item = next(); item; item = next()) {
      try {
        await session.keep(editOf(item));
        storedAs.set(item.id, contentOf(item));
        if (unsaved.get(item.id) === item) {
          unsaved.delete(item.id);
        }
      } catch (error) {
        if (error instanceof Refused && error.reason === "changed-elsewhere") {
          keepBoth(unsaved.get(item.id) ?? item);
        } else {
          refused.add(item);
        }
      }
    }
    failed = new Set(unsaved.keys());
    saving = undefined;
    bringBack();
  }
  function keepBoth(mine: Comment | Reply): void {
    unsaved.delete(mine.id);
    if (!isWanted(mine)) {
      return;
    }
    const copy = asNew(mine);
    copies.add(copy.id);
    unsaved.set(copy.id, copy);
    if (added.has(mine.id)) {
      added.add(copy.id);
    }
    if (draft?.item.id === mine.id) {
      set({ ...draft, item: copy });
    } else {
      toShow = { ...(lastClosed?.item.id === mine.id && lastClosed), item: copy };
    }
  }
  function keep(item: Comment | Reply): void {
    unsaved.set(item.id, item);
    saving ??= saveAll();
  }
  function bringBack(): void {
    tellUnsaved();
    const isOnTheWay = saving !== undefined && !isLost();
    if (draft || isOnTheWay) {
      changed();
      return;
    }
    const items = [...unsaved.values()];
    const item = items.find(({ id }) => id !== lastClosed?.item.id) ?? items[0];
    const next = toShow ?? (item && { ...(lastClosed?.item.id === item.id && lastClosed), item });
    toShow = undefined;
    if (next) {
      set(next);
    } else {
      changed();
    }
  }

  function follow(): void {
    if (!draft || unsaved.has(draft.item.id) || isChanged(draft.item)) {
      return;
    }
    const { item } = draft;
    const unsent = kept(item.id);
    const stored = unsent ?? sent(item);
    const wasSent = !unsent && contentOf(sent(item)) !== sentBefore;
    if (!stored || wasSent || stored["sf:status"] === "withdrawn") {
      set(undefined);
      bringBack();
    } else if (isChanged(stored)) {
      learnIfAdded(unsent);
      storedAs.set(item.id, contentOf(stored));
      set({ ...draft, item: stored });
    }
  }

  function drop(item: Comment | Reply): Promise<void> {
    const edit = editOf(item);
    unsaved.delete(item.id);
    const deletion = Promise.resolve(saving).then(() => session.drop(edit));
    deletions.set(item.id, deletion);
    return deletion;
  }
  async function leave(last: Draft): Promise<boolean> {
    const { item } = last;
    lastClosed = last;
    if (isWanted(item)) {
      if (isChanged(item) || unsaved.has(item.id)) {
        keep(item);
      }
      await saving;
    } else {
      try {
        await drop(item);
      } catch {
        failed = new Set([...failed, item.id]);
        deleted.delete(item.id);
        if (!draft) {
          set(last);
        }
        return false;
      }
    }
    bringBack();
    return !unsaved.has(item.id);
  }
  async function close(): Promise<boolean> {
    const last = draft;
    if (!last) {
      await saving;
      bringBack();
      return unsaved.size === 0;
    }
    if (isLost() && unsaved.has(last.item.id) && isWanted(last.item)) {
      return false;
    }
    set(undefined);
    return leave(last);
  }

  function begin(next: Draft): void {
    const unsent = kept(next.item.id);
    const item = unsaved.get(next.item.id) ?? unsent ?? next.item;
    if (draft?.item.id !== item.id) {
      void close();
      deleted.delete(item.id);
      learnIfAdded(unsent);
      if ([unsent, sent(item)].some((one) => contentOf(one) === contentOf(item))) {
        storedAs.set(item.id, contentOf(item));
      }
      set({ ...next, item });
      if (isWanted(item) && isChanged(item)) {
        keep(item);
      }
    }
  }

  const noteStep = (item: Comment | Reply, before = draft?.item): void => {
    steps = [
      ...steps,
      {
        item,
        before: before?.id === item.id ? before : undefined,
        sentThen: contentOf(sent(item)),
      },
    ];
  };
  const current = (id: string): Comment | Reply | undefined =>
    draft?.item.id === id ? draft.item : (unsaved.get(id) ?? kept(id));
  function lastStep(): Step | undefined {
    steps = steps.filter(({ item, sentThen }) => contentOf(sent(item)) === sentThen);
    const open = steps.filter(({ item: { id } }) => deleted.has(id) || current(id) !== undefined);
    const own = open.findLast(({ item }) => item.id === draft?.item.id);
    return own ?? (draft && !isAboutPage(draft) ? undefined : open.at(-1));
  }
  const markedDraft = (): Comment | undefined =>
    draft?.item.motivation === "commenting" && hasMark(draft.item) ? draft.item : undefined;
  function shownAt(item: Comment | Reply, id = targetsOf(item).at(-1)?.id): Draft {
    const where = lastWhere.get(id ?? "");
    return { item, ...(id !== undefined && { target: id }), ...(where && { where }) };
  }
  function setMarks(item: Comment, target?: string): void {
    if (!hasMark(item) && !isWanted(item)) {
      deleted.add(item.id);
      set(undefined);
      void leave({ item });
      return;
    }
    set(shownAt(item, target));
    if (isWanted(item) || kept(item.id)) {
      keep(item);
    }
  }
  function changeMark(editing: Comment | undefined, changed: Mark["target"]): void {
    if (editing?.target.some(({ id }) => id === changed.id)) {
      noteStep(editing);
      setMarks(withMarkChanged(editing, changed), changed.id);
    }
  }
  async function bringBackDeleted({ item: { id }, before }: Step): Promise<void> {
    await deletions.get(id)?.catch(() => undefined);
    if (before) {
      const stored = contentOf(sent(before));
      if (stored === undefined) {
        storedAs.delete(id);
      } else {
        storedAs.set(id, stored);
      }
      begin(shownAt(before));
    }
  }

  return {
    now: () => draft,
    trouble() {
      if (unsaved.size > 0 && isLost()) {
        return word("write.notConnected");
      }
      if (draft && failed.has(draft.item.id)) {
        return word("write.notKept");
      }
      return draft && copies.has(draft.item.id) ? word("write.changedElsewhere") : "";
    },
    begin(next) {
      begin(next);
      timesBegun += 1;
      changed();
    },
    timesBegun: () => timesBegun,
    write(words) {
      if (!draft || words === wordsOf(draft.item)) {
        return;
      }
      const item = withWords(draft.item, words);
      set({ ...draft, item });
      if (words.trim() !== "" || kept(item.id)) {
        keep(item);
      }
    },
    joinNext(isWanted) {
      isJoiningNext = isWanted;
      changed();
    },
    isWaitingForMark: () => draft !== undefined && isJoiningNext,
    hasUnsent: () =>
      draft !== undefined &&
      isWorthSending(draft.item) &&
      contentOf(draft.item) !== contentOf(sent(draft.item)),
    canUndo: () => lastStep() !== undefined || markedDraft() !== undefined,
    async undo() {
      const step = lastStep();
      const marked = markedDraft();
      if (!step) {
        if (marked) {
          setMarks(withoutLastMark(marked));
        }
        return;
      }
      steps = steps.filter((one) => one !== step);
      const { id } = step.item;
      const now = current(id);
      if (deleted.has(id) || !now) {
        await bringBackDeleted(step);
      } else if (now.motivation === "commenting" && step.before?.motivation !== "replying") {
        begin({ item: now });
        setMarks(withMarksOf(now, step.before));
      }
    },
    clearMarks() {
      const marked = markedDraft();
      if (marked) {
        noteStep(marked);
        setMarks(withMarksOf(marked, undefined));
      }
    },
    deleteUnsent() {
      if (draft) {
        const { item } = draft;
        noteStep(item);
        deleted.add(item.id);
        void close();
      }
    },
    mark({ mark, gesture, box, arrow }) {
      const where = { box, ...(arrow && { arrow }) };
      lastWhere.set(mark.target.id, where);
      const editing = draft?.item.motivation === "commenting" ? draft.item : undefined;
      if ("isChange" in gesture) {
        changeMark(editing, mark.target);
        return;
      }
      const comment = withMark(editing, mark, {
        isJoining: gesture.isJoining || isJoiningNext,
      });
      if (comment !== editing) {
        noteStep(comment);
      }
      const last = draft;
      isJoiningNext = false;
      set({ item: comment, target: mark.target.id, where });
      if (last && last.item.id !== comment.id) {
        void leave(last);
      }
      if (isWanted(comment)) {
        keep(comment);
      }
    },
    moved({ target, ...where }) {
      lastWhere.set(target, where);
      if (draft?.target !== target) {
        return false;
      }
      draft = { ...draft, where };
      return true;
    },
    close,
    add() {
      if (draft) {
        added.add(draft.item.id);
      }
      return close();
    },
    isWanted,
    async areKept(id) {
      await saving;
      return id === undefined ? unsaved.size === 0 : !unsaved.has(id);
    },
    async discard(id) {
      const item = unsaved.get(id) ?? kept(id);
      if (draft?.item.id === id) {
        set(undefined);
      }
      await (item && drop(item));
      bringBack();
    },
    async send() {
      const last = draft;
      if (!last || contentOf(last.item) === contentOf(sent(last.item))) {
        await close();
        return undefined;
      }
      const copiesBefore = copies.size;
      if (isChanged(last.item)) {
        keep(last.item);
      }
      await saving;
      if (unsaved.has(last.item.id) || copies.size > copiesBefore) {
        return undefined;
      }
      try {
        await session.send([last.item.id]);
      } catch (error) {
        return explain(error);
      }
      if (draft?.item.id === last.item.id) {
        set(undefined);
        bringBack();
      }
      return undefined;
    },
    async sendAll(sendable) {
      await close();
      const isOnlyHere = (id: string): boolean => unsaved.has(id) || draft?.item.id === id;
      await session.send(sendable().filter((id) => !isOnlyHere(id)));
    },
    adopt(edit) {
      told += 1;
      learnFrom(edit);
      keep(edit.item);
    },
    resume(writing) {
      learnFrom(writing);
      const { item } = writing;
      const unsent = kept(item.id);
      const wasSent = !unsent && contentOf(item) === contentOf(sent(item));
      if (!isChanged(item) || wasSent) {
        return unsent;
      }
      if (unsent || isWanted(item)) {
        keep(item);
      }
      return item;
    },
    follow,
    bringBack,
    leftBehind: () => ({
      unsaved: [...unsaved.values()].map(editOf),
      ...(draft && { writing: editOf(draft.item) }),
    }),
  };
}
