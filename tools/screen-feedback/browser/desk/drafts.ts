import { asNew } from "../../core/annotation.ts";
import {
  hasMark,
  isWorthKeeping,
  isWorthSending,
  joinedBy,
  type Mark,
  markIn,
  saysSomething,
  withMark,
  withMarkChanged,
  withoutMark,
  withoutMarks,
} from "../../core/compose.ts";
import type { FrameMark, MovedMark, Where, WriteCalls } from "../../core/contracts.ts";
import { withDetailsBefore, withSameLeftOut } from "../../core/details.ts";
import { contentOf, type Edit } from "../../core/edit.ts";
import {
  attachmentsOf,
  filesOf,
  type NoScreenshot,
  newAttachment,
  screenshotsOf,
  withAttachment,
  withMissing,
  withoutFiles,
} from "../../core/files.ts";
import type { Comment, Reply, Snapshot, Target } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import { textOf, withText } from "../../core/text.ts";
import type { DocumentSession, LeftBehind, UnstoredFile } from "../../core/wire.ts";
import type { Connection, Draft, Drafts } from "../slice.ts";
import { word } from "../strings.ts";
import type { Pictures } from "./pictures.ts";
import { redoOf, type Step, type Turn, turned, undoOf } from "./undo-step.ts";

interface Given {
  readonly session: Pick<DocumentSession, keyof WriteCalls>;
  readonly pictures: Pictures;
  readonly kept: (id: string) => Comment | Reply | undefined;
  readonly sent: (item: Comment | Reply) => Comment | Reply | undefined;
  readonly connection: () => Connection;
  readonly explain: (error: unknown) => string;
  readonly changed: () => void;
}
interface OwnDrafts extends Drafts {
  areAtRisk(): boolean;
  mark(made: FrameMark): void;
  moved(moved: MovedMark): boolean;
  isWanted(item: Comment | Reply): boolean;
  adopt(left: Omit<LeftBehind, "writing">): void;
  pending(id: string): Promise<Blob> | undefined;
  resume(writing: Edit): Comment | Reply | undefined;
  follow(): void;
  bringBack(): void;
  leftBehind(): LeftBehind;
}

const targetsOf = (item: Comment | Reply): readonly Target[] =>
  item.motivation === "commenting" ? item.target : [];

const isUnmarked = (item: Comment | Reply): boolean =>
  item.motivation === "commenting" && !hasMark(item);

type Drawn = Mark["target"] & { readonly state: Snapshot };
type Wish = () => readonly string[];
const patienceWhenSent = 4000;

export function openDrafts(given: Given): OwnDrafts {
  const { session, pictures, kept, sent, connection, explain, changed } = given;
  const isDisconnected = (): boolean => connection() !== "connected";
  const unsaved = new Map<string, Comment | Reply>();
  const unstored = new Map<string, UnstoredFile>();
  const unnamed = new Set<string>();
  const filesWhenSaved = new WeakMap<Comment | Reply, number>();
  const storedAs = new Map<string, string>();
  const unanswered = new Map<string, readonly string[]>();
  const copies = new Set<string>();
  let draft: Draft | undefined;
  let lastClosed: Draft | undefined;
  let toShow: Draft | undefined;
  let sentBefore: string | undefined;
  let saving: Promise<void> | undefined;
  let savingWords: Promise<void> | undefined;
  let step = Promise.withResolvers<void>();
  let onItsWay: Comment | Reply | undefined;
  const mayReturn = new Set<Comment | Reply>();
  const lost = new Map<string, NoScreenshot>();
  let failed: ReadonlySet<string> = new Set();
  let waitsFor: "mark" | "area" | undefined;
  let told = 0;
  const lastWhere = new Map<string, Where>();
  const added = new Set<string>();
  const begunByMark = new Set<string>();
  const deleted = new Set<string>();
  const deletions = new Map<string, Promise<void>>();
  const dropsToCome = new Set<string>();
  const wishesToSend = new Set<Wish>();
  const wishOf = new Map<string, Wish>();
  let steps: readonly Step[] = [];
  let undone: readonly Step[] = [];
  const filesOfUndone = new Map<string, UnstoredFile>();
  let lastTurned: string | undefined;
  let timesBegun = 0;
  let openedByItself: string | undefined;

  const isWanted = (item: Comment | Reply): boolean =>
    !deleted.has(item.id) && (isWorthKeeping(item) || (added.has(item.id) && isWorthSending(item)));
  function isToSend({ id }: Comment | Reply): boolean {
    const wish = wishOf.get(id);
    return wish !== undefined && wishesToSend.has(wish);
  }
  const isBeingSent = (id: string): boolean =>
    !isDisconnected() && [...wishesToSend].some((wish) => wish().includes(id));
  const isChanged = (item: Comment | Reply): boolean => contentOf(item) !== storedAs.get(item.id);
  const asStoredNow = <One extends Comment | Reply>(item: One): One =>
    withMissing(item, unstored, "unfinished");
  const editOf = (item: Comment | Reply): Edit => basedOnStored(asStoredNow(item));
  function basedOnStored(item: Comment | Reply): Edit {
    const basedOn = storedAs.get(item.id);
    const asked = unanswered.get(item.id);
    return { item, ...(basedOn !== undefined && { basedOn }), ...(asked && { unanswered: asked }) };
  }
  function learnFrom({ item, basedOn, unanswered: asked }: Edit): void {
    if (basedOn !== undefined) {
      storedAs.set(item.id, basedOn);
    }
    if (asked) {
      unanswered.set(item.id, asked);
    }
  }
  function learnIfAdded(stored: Comment | Reply | undefined): void {
    if (stored && !isWorthKeeping(stored)) {
      added.add(stored.id);
    }
  }
  function tellUnsaved(): void {
    const closed = [...unsaved.values()].filter(({ id }) => id !== draft?.item.id);
    if (closed.length + told > 0) {
      told = closed.length;
      session.setUnsaved(closed.map(editOf));
    }
  }
  function set(next: Draft | undefined, { isByItself = false } = {}): void {
    if (next?.item.id !== draft?.item.id) {
      openedByItself = isByItself ? next?.item.id : undefined;
      waitsFor = undefined;
      sentBefore = next && contentOf(sent(next.item));
    }
    if (toShow?.item.id === next?.item.id) {
      toShow = undefined;
    }
    draft = next && { ...next, item: withoutLost(next.item) };
    deleted.delete(next?.item.id ?? "");
    tellHeld();
    changed();
  }
  function tellHeld(): void {
    tellUnsaved();
    session.setWriting(draft && editOf(draft.item));
  }
  function dropUnnamed(): void {
    const items = [
      ...unsaved.values(),
      ...mayReturn,
      ...steps.flatMap(({ item, before, after }) => [item, before ?? [], after ?? []].flat()),
      ...(draft ? [draft.item] : []),
    ];
    const named = new Set(items.flatMap(filesOf));
    const mayComeAgain = new Set(undone.flatMap(({ after }) => (after ? filesOf(after) : [])));
    for (const [id, file] of [...unstored].filter(([one]) => !named.has(one))) {
      unstored.delete(id);
      if (mayComeAgain.has(id)) {
        filesOfUndone.set(id, file);
      }
    }
  }

  async function saveWords(item: Comment | Reply): Promise<boolean> {
    const edit = editOf(item);
    onItsWay = edit.item;
    unanswered.set(item.id, [...(edit.unanswered ?? []), contentOf(edit.item)]);
    try {
      await session.keep(edit);
    } catch (error) {
      if (error instanceof Refused && error.reason === "changed-elsewhere") {
        unanswered.delete(item.id);
        keepBoth(unsaved.get(item.id));
        return true;
      }
      return false;
    }
    storedAs.set(item.id, contentOf(edit.item));
    unanswered.delete(item.id);
    const named = filesOf(edit.item);
    for (const id of named) {
      unnamed.delete(id);
    }
    filesWhenSaved.set(item, named.length);
    if (edit.item === item && unsaved.get(item.id) === item) {
      unsaved.delete(item.id);
    }
    return true;
  }
  async function saveFile(id: string, { name, content }: UnstoredFile): Promise<void> {
    let why: unknown;
    const file = await readable(content).catch((error: unknown) => {
      why = error;
    });
    dropUnnamed();
    if (!unstored.has(id)) {
      return;
    }
    const isStored = file
      ? await session.keepFile(id, { name, content: file }).then(() => true, isRefused)
      : false;
    if (!isStored) {
      leaveOut(id, why);
      return;
    }
    if (unstored.delete(id)) {
      unnamed.add(id);
      tellHeld();
    }
  }
  function leaveOut(id: string, why: unknown): void {
    unstored.delete(id);
    lost.set(id, reasonIn(why));
    for (const item of unsaved.values()) {
      unsaved.set(item.id, withoutLost(item));
    }
    if (draft) {
      set(draft);
    }
  }
  const withoutLost = <One extends Comment | Reply>(item: One): One =>
    [...lost].reduce(
      (left, [id, why]) => withMissing(left, { has: (one) => one === id }, why),
      item,
    );
  const nextWords = (refused?: ReadonlySet<Comment | Reply>): Comment | Reply | undefined =>
    [...unsaved.values()].find(
      (one) =>
        !refused?.has(one) &&
        filesWhenSaved.get(one) !== filesOf(withoutFiles(one, unstored)).length,
    );
  async function saveAllWords(first: Comment | Reply): Promise<void> {
    const refused = new Set<Comment | Reply>();
    for (let item: typeof first | undefined = first; item; item = nextWords(refused)) {
      if (!(await saveWords(item))) {
        refused.add(item);
      }
    }
    failed = new Set([...refused].map(({ id }) => id));
    savingWords = undefined;
    onItsWay = undefined;
    stepOn();
    changed();
  }
  async function savesWords(): Promise<void> {
    const first = nextWords();
    if (!savingWords && first) {
      savingWords = saveAllWords(first);
    }
    await savingWords;
  }
  function stepOn(): void {
    step.resolve();
    step = Promise.withResolvers();
  }
  const firstReady = (): Promise<[string, UnstoredFile] | undefined> =>
    Promise.race([
      step.promise.then(() => undefined),
      ...[...unstored].map(async (file) => {
        await Promise.resolve(file[1].content).catch(() => undefined);
        return file;
      }),
    ]);
  async function saveAll(): Promise<void> {
    try {
      await savesWords();
      while (unstored.size > 0 || savingWords !== undefined) {
        stepOn();
        const [id = "", file] = (unstored.size > 0 && (await firstReady())) || [];
        await (file && unstored.get(id) === file && saveFile(id, file));
        await savesWords();
      }
    } catch {
      failed = new Set(unsaved.keys());
    }
    saving = undefined;
    stepOn();
    bringBack();
  }
  function save(): void {
    void savesWords();
    saving ??= saveAll();
    stepOn();
  }
  async function untilSaved(ids: readonly string[]): Promise<void> {
    while (saving !== undefined && ids.some((id) => unsaved.has(id))) {
      await step.promise;
    }
  }
  function leaveOutLate(ids: readonly string[]): void {
    const items = ids.flatMap((id) => unsaved.get(id) ?? []);
    const late = items.flatMap(screenshotsOf).filter((id) => unstored.has(id));
    if (late.length > 0 && !isDisconnected()) {
      for (const id of late) {
        leaveOut(id, new Refused("no-picture", "late-capturing"));
      }
      save();
    }
  }
  async function untilMaySend(ids: readonly string[]): Promise<void> {
    const timer = setTimeout(() => leaveOutLate(ids), patienceWhenSent);
    await untilSaved(ids);
    clearTimeout(timer);
  }
  function keepBoth(mine: Comment | Reply | undefined): void {
    unsaved.delete(mine?.id ?? "");
    if (!mine || !isWanted(mine)) {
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
  function keep(given: Comment | Reply): void {
    const item = withoutLost(given);
    unsaved.set(item.id, item);
    filesWhenSaved.delete(item);
    save();
  }
  function bringBack(): void {
    tellUnsaved();
    const isOnTheWay = saving !== undefined && !isDisconnected();
    if (draft || isOnTheWay) {
      changed();
      return;
    }
    const items = [...unsaved.values()];
    const item = items.find(({ id }) => id !== lastClosed?.item.id) ?? items[0];
    const next = toShow ?? (item && { ...(lastClosed?.item.id === item.id && lastClosed), item });
    toShow = undefined;
    if (next) {
      set(next, { isByItself: true });
    } else {
      changed();
    }
  }

  function change(next: Draft): void {
    let { item } = next;
    const last = draft?.item;
    if (item.motivation === "commenting" && !hasMark(item) && saysSomething(item)) {
      const [target] = item.target;
      if (target.state === undefined) {
        item = { ...item, target: [{ ...target, state: beginSnapshot() }] };
        if (last?.id === item.id && last.motivation === "commenting") {
          item = withSameLeftOut(item, last);
        }
      }
    }
    takeBackWish(item);
    set({ ...next, item });
    if (isWanted(item) || unsaved.has(item.id) || kept(item.id)) {
      keep(item);
    }
  }
  function takeBackWish({ id }: Comment | Reply): void {
    const wish = wishOf.get(id);
    if (wish && isDisconnected()) {
      wishesToSend.delete(wish);
    }
  }
  function beginSnapshot(...about: Parameters<Pictures["begin"]>): Snapshot {
    const { snapshot, files } = pictures.begin(...about);
    for (const [id, file] of files) {
      unstored.set(id, file);
    }
    return snapshot;
  }

  function follow(): void {
    if (!draft || unsaved.has(draft.item.id) || isChanged(draft.item)) {
      return;
    }
    const { item } = draft;
    const own = kept(item.id);
    const stored = own ?? sent(item);
    const wasSent = !own && contentOf(sent(item)) !== sentBefore;
    if (!stored || wasSent || stored["sf:status"] === "withdrawn") {
      set(undefined);
      bringBack();
    } else if (isChanged(stored)) {
      learnIfAdded(own);
      storedAs.set(item.id, contentOf(stored));
      set({ ...draft, item: stored });
    }
  }

  function drop(item: Comment | Reply): Promise<void> {
    const deletion = dropNow(item);
    deletions.set(item.id, deletion);
    return deletion;
  }
  async function dropNow(item: Comment | Reply): Promise<void> {
    const known = editOf(item);
    const own = onItsWay?.id === item.id ? contentOf(onItsWay) : undefined;
    unsaved.delete(item.id);
    const isOnlyHere = !(kept(item.id) || own || known.basedOn || known.unanswered);
    if (isOnlyHere) {
      return;
    }
    mayReturn.add(item);
    dropsToCome.add(item.id);
    try {
      await savingWords;
      if (!dropsToCome.delete(item.id)) {
        return;
      }
      const isOwnStored = own !== undefined && storedAs.get(item.id) === own;
      await session.drop(isOwnStored ? editOf(item) : known);
    } finally {
      mayReturn.delete(item);
    }
  }
  async function leave(last: Draft): Promise<boolean> {
    const { item } = last;
    lastClosed = last;
    if (isWanted(item)) {
      if (isChanged(item) || unsaved.has(item.id)) {
        keep(item);
      }
      await untilSaved([item.id]);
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
    if (isDisconnected() && unsaved.has(last.item.id) && isWanted(last.item)) {
      return false;
    }
    set(undefined);
    return leave(last);
  }

  function begin(next: Draft): void {
    const stored = kept(next.item.id);
    const item = unsaved.get(next.item.id) ?? stored ?? next.item;
    if (draft?.item.id !== item.id) {
      void close();
      learnIfAdded(stored);
      if ([stored, sent(item)].some((one) => contentOf(one) === contentOf(item))) {
        storedAs.set(item.id, contentOf(item));
      }
      set({ ...next, item });
      if (isWanted(item) && isChanged(item)) {
        keep(item);
      }
    }
  }

  function noteStep(
    before: Comment | Reply | undefined,
    after?: Comment,
    { isDeletion = false } = {},
  ): void {
    const item = after ?? before;
    if (item) {
      const wasClosed = before !== undefined && draft?.item.id !== item.id;
      const sentThen = contentOf(sent(item));
      steps = [...steps, { item, before, after, sentThen, wasClosed, isDeletion }];
      undone = [];
      filesOfUndone.clear();
    }
  }
  const current = (id: string): Comment | Reply | undefined =>
    draft?.item.id === id ? draft.item : (unsaved.get(id) ?? kept(id));
  const sinceSent = (all: readonly Step[]): readonly Step[] =>
    all.filter(({ item, sentThen }) => contentOf(sent(item)) === sentThen);
  const isFreeForOthers = (): boolean => !draft || isUnmarked(draft.item);
  function lastStep(): Step | undefined {
    steps = sinceSent(steps);
    const open = steps.filter(({ item: { id } }) => deleted.has(id) || current(id) !== undefined);
    const last = open.at(-1);
    const own = open.findLast(({ item }) => item.id === draft?.item.id);
    const isFirst = last?.wasClosed || openedByItself !== undefined;
    return isFirst ? last : (own ?? (isFreeForOthers() ? last : undefined));
  }
  function lastUndone(): Step | undefined {
    undone = sinceSent(undone);
    const last = undone.at(-1);
    const isThere = last && (current(last.item.id) ?? (last.after && deleted.has(last.item.id)));
    const isMeant =
      last?.wasClosed ||
      isFreeForOthers() ||
      [last?.item.id, lastTurned].includes(draft?.item.id ?? "");
    return isThere && isMeant ? last : undefined;
  }
  const isEmpty = (item: Comment): boolean => !hasMark(item) && !isWanted(item);
  const isOutOfReach = ({ item: { id } }: Step): boolean =>
    isDisconnected() && kept(id) !== undefined && !deleted.has(id);
  function leavesNothing({ item }: Step, turn: Turn): boolean {
    const next = turned(current(item.id), turn);
    return next !== undefined && isEmpty(next);
  }
  function stepToUndo(): Step | undefined {
    const step = lastStep();
    return step && isOutOfReach(step) && leavesNothing(step, undoOf(step)) ? undefined : step;
  }
  function stepToRedo(): Step | undefined {
    const step = lastUndone();
    const isDeletion = step && (step.after === undefined || leavesNothing(step, redoOf(step)));
    return step && isDeletion && isOutOfReach(step) ? undefined : step;
  }
  function bringFilesBack(item: Comment): void {
    for (const id of filesOf(item)) {
      const file = filesOfUndone.get(id);
      if (file) {
        unstored.set(id, file);
        filesOfUndone.delete(id);
      }
    }
  }
  const markedDraft = (): Comment | undefined =>
    draft?.item.motivation === "commenting" && hasMark(draft.item) ? draft.item : undefined;
  function shownAt(item: Comment | Reply, id = targetsOf(item).at(-1)?.id): Draft {
    const where = lastWhere.get(id ?? "");
    return { item, ...(id !== undefined && { target: id }), ...(where && { where }) };
  }
  function setMarks(item: Comment, target?: string): void {
    if (isEmpty(item)) {
      deleted.add(item.id);
      set(undefined);
      void leave({ item });
      return;
    }
    change(shownAt(item, target));
  }
  const whereOf = ({ box, arrow }: Where): Where => ({ box, ...(arrow && { arrow }) });
  function drawnNow(joined: Comment | undefined, made: Omit<FrameMark, "gesture">): Drawn {
    const { box: _box, arrow: _arrow, ...drawn } = made;
    return { ...made.mark.target, state: beginSnapshot(joined, drawn) };
  }
  function changeMark(editing: Comment, { gesture: _, ...made }: FrameMark): void {
    const { id } = made.mark.target;
    if (editing.target.some((one) => one.id === id)) {
      const changed = withDetailsBefore(drawnNow(editing, made), editing);
      lastWhere.set(id, whereOf(made));
      const after = withMarkChanged(editing, changed);
      noteStep(editing, after);
      setMarks(after, id);
      save();
    }
  }
  function addMark(
    editing: Comment | undefined,
    { gesture: _, ...made }: FrameMark,
    how: Parameters<typeof joinedBy>[1],
  ): void {
    const target = drawnNow(joinedBy(editing, how), made);
    const comment = withMark(editing, { ...made.mark, target }, how);
    const { id: marked } = markIn(comment, target) ?? target;
    const where = whereOf(made);
    lastWhere.set(marked, where);
    if (comment !== editing) {
      noteStep(comment.id === editing?.id ? editing : undefined, comment);
    }
    if (comment.id !== editing?.id) {
      begunByMark.add(comment.id);
    }
    const last = draft;
    waitsFor = undefined;
    change({ item: comment, target: marked, where });
    save();
    if (last && last.item.id !== comment.id) {
      void leave(last);
    }
  }
  async function bringBackDeleted(item: Comment | Reply, isToOpen: boolean): Promise<void> {
    const { id } = item;
    const isStillStored = dropsToCome.delete(id);
    if (!isStillStored) {
      await deletions.get(id)?.catch(() => undefined);
      const stored = contentOf(sent(item));
      if (stored === undefined) {
        storedAs.delete(id);
      } else {
        storedAs.set(id, stored);
      }
    }
    if (isToOpen) {
      begin(shownAt(item));
    } else {
      deleted.delete(id);
      keep(item);
      changed();
    }
  }
  async function turn({ item: { id }, wasClosed }: Step, [from, to]: Turn): Promise<void> {
    lastTurned = id;
    const now = current(id);
    const isToOpen = !wasClosed || draft?.item.id === id;
    const next = turned(now, [from, to]);
    if (deleted.has(id) || !now) {
      await (to && bringBackDeleted(to, isToOpen));
    } else if (next && isToOpen) {
      begin({ item: now });
      setMarks(next);
    } else if (next) {
      keep(next);
      changed();
    }
  }
  const isAttaching = (): boolean =>
    draft !== undefined &&
    attachmentsOf(draft.item).some(({ id }) => unstored.has(id) || unnamed.has(id));
  function aboutDraft(): readonly string[] {
    const missing = draft?.item["sf:missingFiles"] ?? [];
    return [
      ...(draft && copies.has(draft.item.id) ? [word("write.changedElsewhere")] : []),
      ...(missing.length > 0 ? [word("write.missing", { names: missing.join(", ") })] : []),
      ...(isAttaching() ? [word("write.keepsFile")] : []),
    ];
  }
  async function onceSaved<Result>(
    ids: readonly string[],
    act: (saved: readonly string[]) => Promise<Result>,
    wish = (): readonly string[] => ids,
  ): Promise<Result | undefined> {
    wishesToSend.add(wish);
    const copiesBefore = copies.size;
    try {
      await untilMaySend(ids);
      const isWanted = wishesToSend.has(wish) && copies.size === copiesBefore;
      const saved = ids.filter((id) => !(unsaved.has(id) || deleted.has(id)));
      return isWanted && saved.length > 0 ? await act(saved) : undefined;
    } finally {
      wishesToSend.delete(wish);
      changed();
    }
  }
  async function sendForOther(ids: readonly string[]): Promise<void> {
    await onceSaved(ids, sendSaved).catch(() => undefined);
  }
  async function sendSaved(ids: readonly string[]): Promise<void> {
    await session.send(ids);
    const open = draft?.item.id;
    if (open !== undefined && ids.includes(open) && !unsaved.has(open) && !kept(open)) {
      set(undefined);
    }
  }
  async function sendDraft(): Promise<string | undefined> {
    const last = draft;
    if (!last || contentOf(last.item) === contentOf(sent(last.item))) {
      await close();
      return undefined;
    }
    const { item } = last;
    if (isToSend(item)) {
      return undefined;
    }
    if (isChanged(item)) {
      keep(item);
    }
    const wish = (): readonly string[] => [item.id];
    wishOf.set(item.id, wish);
    const done = onceSaved([item.id], () => deliver(last), wish);
    if (isDisconnected()) {
      changed();
    } else {
      lastClosed = last;
      set(undefined);
    }
    return done;
  }
  async function sendClosed(id: string): Promise<string | undefined> {
    try {
      const done = onceSaved([id], sendSaved);
      changed();
      await done;
    } catch (error) {
      return explain(error);
    }
    return undefined;
  }
  async function deliver(last: Draft): Promise<string | undefined> {
    const { item } = last;
    try {
      await sendSaved([item.id]);
    } catch (error) {
      if (!draft) {
        set({ ...last, item: unsaved.get(item.id) ?? kept(item.id) ?? item });
      }
      return explain(error);
    }
    bringBack();
    return undefined;
  }

  function deleteOne(id = draft?.item.id, { isDeletion = true } = {}): void {
    const item = id === undefined ? undefined : current(id);
    if (item) {
      noteStep(item, undefined, { isDeletion });
      deleteDraft(item);
    }
  }
  function deleteDraft(item: Comment | Reply): void {
    deleted.add(item.id);
    void (draft?.item.id === item.id ? close() : leave({ item }));
  }
  function handOver(): LeftBehind {
    const toSend = [...wishesToSend].flatMap((ids) => ids());
    const left = {
      unsaved: [...unsaved.values()].map(basedOnStored),
      unstored: new Map(unstored),
      ...(toSend.length > 0 && { toSend }),
      ...(draft && { writing: basedOnStored(draft.item) }),
    };
    unsaved.clear();
    unstored.clear();
    wishesToSend.clear();
    draft = undefined;
    toShow = undefined;
    told = 0;
    stepOn();
    return left;
  }
  const isOnlyMarked = (item: Comment | Reply): boolean =>
    begunByMark.has(item.id) && !saysSomething(item) && item["sf:missingFiles"] === undefined;

  return {
    now: () => draft,
    trouble() {
      const now = connection();
      const isWaiting = draft !== undefined && isToSend(draft.item);
      if (now !== "connected" && (isWaiting || unsaved.size > 0 || isAttaching())) {
        const what = word(isWaiting ? "write.notSentYet" : "write.notSavedYet");
        return `${what} ${word(`write.${now}`)}`;
      }
      return draft && failed.has(draft.item.id) ? word("write.notSaved") : aboutDraft().join(" ");
    },
    areAtRisk: () => unsaved.size > 0 || isAttaching(),
    begin(next) {
      begin(next);
      timesBegun += 1;
      changed();
    },
    timesBegun: () => timesBegun,
    write(words) {
      if (!draft || words === textOf(draft.item)) {
        return;
      }
      change({ ...draft, item: withText(draft.item, words) });
    },
    revise(item) {
      if (draft?.item.id === item.id) {
        change({ ...draft, item });
      }
    },
    attach(id, { type, ...file }) {
      if (draft) {
        unstored.set(id, file);
        Promise.resolve(file.content).catch((why: unknown) => leaveOut(id, why));
        change({
          ...draft,
          item: withAttachment(draft.item, newAttachment(id, { ...file, type })),
        });
      }
    },
    pending(id) {
      const file = unstored.get(id);
      return file && Promise.resolve(file.content);
    },
    detach(id) {
      if (draft) {
        change({ ...draft, item: withoutFiles(draft.item, { has: (one) => one === id }) });
      }
    },
    waitFor(what) {
      waitsFor = what;
      changed();
    },
    waitsFor: () => (draft ? waitsFor : undefined),
    isDraft: () =>
      draft !== undefined &&
      isWorthSending(draft.item) &&
      contentOf(draft.item) !== contentOf(sent(draft.item)),
    canUndo: () => stepToUndo() !== undefined,
    async undo() {
      const step = stepToUndo();
      if (!step) {
        return;
      }
      steps = steps.filter((one) => one !== step);
      undone = [...undone, step];
      await turn(step, undoOf(step));
    },
    canRedo: () => stepToRedo() !== undefined,
    async redo() {
      const step = stepToRedo();
      if (!step) {
        return;
      }
      const { after } = step;
      const { id } = step.item;
      undone = undone.filter((one) => one !== step);
      const now = current(id);
      if (after) {
        steps = [...steps, step];
        bringFilesBack(after);
        await turn(step, redoOf(step));
        save();
      } else if (now) {
        lastTurned = id;
        steps = [...steps, { ...step, before: now }];
        if (!step.wasClosed) {
          begin({ item: now });
        }
        deleteDraft(now);
      }
    },
    clearMarks() {
      const marked = markedDraft();
      if (marked) {
        const after = withoutMarks(marked);
        noteStep(marked, after);
        setMarks(after);
      }
    },
    deleteMark(id, target) {
      const now = current(id);
      if (now?.motivation === "commenting" && now.target.some((one) => one.id === target)) {
        const after = withoutMark(now, target);
        noteStep(now, after, { isDeletion: true });
        if (draft?.item.id === id) {
          setMarks(after);
        } else {
          keep(after);
          changed();
        }
      }
    },
    deleteDraft: (id) => deleteOne(id),
    lastDeletion() {
      const step = stepToUndo();
      return step?.isDeletion ? step : undefined;
    },
    mark(made) {
      const editing = draft?.item.motivation === "commenting" ? draft.item : undefined;
      if (!("isChange" in made.gesture)) {
        addMark(editing, made, { isJoining: made.gesture.isJoining || waitsFor === "mark" });
      } else if (editing) {
        changeMark(editing, made);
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
    dismiss() {
      if (draft && isOnlyMarked(draft.item)) {
        deleteOne(undefined, { isDeletion: false });
      } else {
        void close();
      }
    },
    add() {
      if (draft) {
        added.add(draft.item.id);
        begunByMark.delete(draft.item.id);
      }
      return close();
    },
    isWanted,
    isBeingSent,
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
    send: (id = draft?.item.id) =>
      id === undefined || id === draft?.item.id ? sendDraft() : sendClosed(id),
    async sendAll(sendable) {
      const all = (): readonly string[] => [...sendable(), ...unsaved.keys()];
      const closing = draft && close();
      const isOpen = draft !== undefined;
      const ids = all();
      wishesToSend.add(all);
      changed();
      try {
        await Promise.all([closing, isOpen || untilMaySend(ids)]);
        if (wishesToSend.has(all)) {
          const isOnlyHere = (id: string): boolean => unsaved.has(id) || draft?.item.id === id;
          await session.send(sendable().filter((id) => !isOnlyHere(id)));
        }
      } finally {
        wishesToSend.delete(all);
        changed();
      }
    },
    latest: <One extends Comment | Reply>(item: One) => (unsaved.get(item.id) as One) ?? item,
    adopt(left) {
      for (const [id, file] of left.unstored) {
        unstored.set(id, file);
      }
      told += left.unsaved.length;
      for (const one of left.unsaved) {
        learnFrom(one);
        keep(one.item);
      }
      if (left.toSend) {
        void sendForOther(left.toSend);
      }
    },
    resume(writing) {
      learnFrom(writing);
      const { item } = writing;
      const stored = kept(item.id);
      const wasSent = !stored && contentOf(item) === contentOf(sent(item));
      if (!isChanged(item) || wasSent) {
        return stored;
      }
      if (stored || isWanted(item)) {
        keep(item);
      }
      return item;
    },
    follow,
    bringBack,
    leftBehind: handOver,
  };
}

async function readable(content: UnstoredFile["content"]): Promise<Blob> {
  const file = await content;
  await file.slice(0, 1).arrayBuffer();
  return file;
}
const reasonsOfCamera: readonly NoScreenshot[] = [
  "private",
  "late-waiting",
  "late-finding",
  "late-hiding",
  "late-capturing",
  "late-showing",
];
const reasonIn = (why: unknown): NoScreenshot =>
  reasonsOfCamera.find((one) => why instanceof Refused && why.about === one) ?? "failed";
function isRefused(error: unknown): false {
  if (error instanceof Refused) {
    return false;
  }
  throw error;
}
