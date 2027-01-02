import { word } from "./strings.ts";
import { fitting, type Setting, type Value, type Values } from "./value.ts";

export type Slot = "A" | "B";
export type Settings = Readonly<Record<string, Setting>>;
export interface Spot {
  readonly subject: string;
  readonly id: string;
}
/** A value that is not where it began, however many drags led there. */
export interface Changed {
  readonly id: string;
  readonly from: Setting;
  readonly to: Setting;
  /** A role, never a name. */
  readonly by: string;
  /** Milliseconds since 1970. */
  readonly at: number;
}
interface Pages {
  list: Values;
  readonly kept: Map<string, Settings>;
  readonly slots: Record<Slot, { name: string; settings: Settings }>;
  active: Slot;
}
interface Change {
  readonly subject: string;
  readonly slot: Slot;
  readonly words: string;
  readonly from: Settings;
  to: Settings;
  readonly names: { before: string; after: string };
}
interface Touch {
  readonly by: string;
  readonly at: number;
}
interface Sent {
  readonly slot: Slot;
  readonly settings: Settings;
  readonly lastBefore: Change | undefined;
  readonly nextThen: Change | undefined;
}

export interface History {
  readonly place: number;
  readonly count: number;
  /** What going back would undo, and what going forward would do again. */
  readonly last: string;
  readonly next: string;
}

const startName = "";
/** What a person reads for a preset. The one that the values began with has no name of its own. */
export const titleOfPreset = (name = startName): string => name || word("presets.start");

export const otherSlot: Readonly<Record<Slot, Slot>> = { A: "B", B: "A" };

export const settingsIn = ({ values }: Values): Settings =>
  Object.fromEntries(Object.entries(values).map(([id, { now }]) => [id, now]));
const startOf = ({ values }: Values): Settings =>
  Object.fromEntries(Object.entries(values).map(([id, { start }]) => [id, start]));

/** The settings in two slots for each subject, and every change made to them, in order. */
export class ValueBook {
  /** The role of whoever has the values in hand now, such as "player". */
  by = "";
  readonly #pages = new Map<string, Pages>();
  readonly #changes: Change[] = [];
  #place = 0;
  #open: { readonly key: string; readonly change: Change } | undefined;
  #peeked: string | undefined;
  readonly #listeners: ((subject: string) => void)[] = [];
  /** By subject: who touched which value last. The one touched last stands last. */
  readonly #touched = new Map<string, Map<string, Touch>>();

  constructor(lists: readonly Values[]) {
    for (const list of lists) {
      const settings = settingsIn(list);
      this.#pages.set(list.subject, {
        list,
        active: "A",
        kept: new Map([[startName, startOf(list)]]),
        slots: { A: { name: startName, settings }, B: { name: startName, settings } },
      });
    }
  }

  onChange(listener: (subject: string) => void): void {
    this.#listeners.push(listener);
  }

  get subjects(): string[] {
    return [...this.#pages.keys()];
  }

  #pagesOf(subject: string): Pages {
    const pages = this.#pages.get(subject);
    if (!pages) {
      throw new Error(`There are no values for "${subject}".`);
    }
    return pages;
  }

  listOf(subject: string): Values {
    return this.#pagesOf(subject).list;
  }

  /** What a person reads for a subject. */
  titleOf(subject: string): string {
    return this.listOf(subject).name ?? subject;
  }

  valueOf({ subject, id }: Spot): Value {
    const value = this.listOf(subject).values[id];
    if (!value) {
      throw new Error(`${subject} has no value "${id}".`);
    }
    return value;
  }

  /** The values file of one subject, with the settings of one slot. Left out, that is the slot seen now. */
  valuesOf(subject: string, slot = this.shownOf(subject)): Values {
    const { list } = this.#pagesOf(subject);
    const settings = this.settingsOf(subject, slot);
    return {
      ...list,
      values: Object.fromEntries(
        Object.entries(list.values).map(([id, value]) => [
          id,
          { ...value, now: settings[id] ?? value.now },
        ]),
      ),
    };
  }

  /** The slot in use. Every change goes there. */
  activeOf(subject: string): Slot {
    return this.#pagesOf(subject).active;
  }

  /** The slot seen now: the one in use, or the other one during a peek. */
  shownOf(subject: string): Slot {
    const active = this.activeOf(subject);
    return subject === this.#peeked ? otherSlot[active] : active;
  }

  get peekedSubject(): string | undefined {
    return this.#peeked;
  }

  /** Shows the other slot of a subject, until it is called without one. The slot in use stays in use. */
  peek(subject: string | undefined): void {
    const before = this.#peeked;
    this.#peeked = subject;
    for (const one of new Set([before, subject])) {
      if (one !== undefined) {
        this.#tell(one);
      }
    }
  }

  settingsOf(subject: string, slot = this.activeOf(subject)): Settings {
    return this.#pagesOf(subject).slots[slot].settings;
  }

  nameOf(subject: string, slot: Slot): string {
    return this.#pagesOf(subject).slots[slot].name;
  }

  /** Whether a slot differs from what was saved under its name. */
  isUnsaved(subject: string, slot = this.activeOf(subject)): boolean {
    const { slots, kept } = this.#pagesOf(subject);
    const { name, settings } = slots[slot];
    const before = kept.get(name) ?? {};
    return Object.keys(settings).some((id) => settings[id] !== before[id]);
  }

  now({ subject, id }: Spot): Setting {
    return this.settingsOf(subject, this.shownOf(subject))[id] as Setting;
  }

  other({ subject, id }: Spot): Setting {
    return this.settingsOf(subject, otherSlot[this.shownOf(subject)])[id] as Setting;
  }

  isChanged(spot: Spot): boolean {
    return this.now(spot) !== this.valueOf(spot).start;
  }

  isDifferent(spot: Spot): boolean {
    return this.now(spot) !== this.other(spot);
  }

  idsOf(subject: string, wanted: (spot: Spot) => boolean = () => true): string[] {
    return Object.keys(this.listOf(subject).values).filter((id) => wanted({ subject, id }));
  }

  /** One line for each value that is not at its start, in the order they were last touched. */
  changed(subject: string): readonly Changed[] {
    const touched = this.#touched.get(subject);
    const order = [...(touched?.keys() ?? [])];
    const placeOf = (id: string): number => order.indexOf(id);
    const settings = this.settingsOf(subject);
    return this.idsOf(subject, (spot) => settings[spot.id] !== this.valueOf(spot).start)
      .toSorted((one, other) => placeOf(one) - placeOf(other))
      .map((id) => ({
        id,
        from: this.valueOf({ subject, id }).start,
        to: settings[id] as Setting,
        by: touched?.get(id)?.by ?? this.by,
        at: touched?.get(id)?.at ?? 0,
      }));
  }

  /** Who changed what and when, as a run before this one kept it. Load its settings first. */
  remember(subject: string, changes: readonly Changed[]): void {
    this.#touched.set(subject, new Map(changes.map(({ id, by, at }) => [id, { by, at }])));
  }

  /** Moves one value. Calls in a row on the same value are one change until settle. */
  set(spot: Spot, to: Setting): void {
    const { subject, id } = spot;
    const slot = this.activeOf(subject);
    if (this.settingsOf(subject, slot)[id] === to) {
      return;
    }
    const key = `${subject} ${slot} ${id}`;
    if (this.#open?.key === key) {
      this.#open.change.to = { [id]: to };
      this.#write(subject, slot, { [id]: to });
    } else {
      const change = this.#record({ subject, words: this.valueOf(spot).label, to: { [id]: to } });
      this.#open = change && { key, change };
    }
  }

  settle(): void {
    const change = this.#open?.change;
    this.#open = undefined;
    const isBack =
      change && Object.keys(change.to).every((id) => change.to[id] === change.from[id]);
    if (isBack) {
      this.#changes.pop();
      this.#place = this.#changes.length;
      this.#tell(change.subject);
    }
  }

  reset({ subject, id }: Spot): void {
    this.settle();
    this.set({ subject, id }, this.valueOf({ subject, id }).start);
    this.settle();
  }

  /** Puts several values back as one change. The others stay as they are. */
  resetMany(subject: string, ids: readonly string[]): void {
    this.settle();
    const to = Object.fromEntries(ids.map((id) => [id, this.valueOf({ subject, id }).start]));
    this.#record({ subject, words: word("history.putBack", { count: ids.length }), to });
  }

  /** Takes over the same values as they are elsewhere now. Their history begins anew. */
  follow(list: Values, name = startName): void {
    const { subject } = list;
    const pages = this.#pagesOf(subject);
    const isOther = (change: Change): boolean => change.subject !== subject;
    const left = this.#changes.filter(isOther);
    this.#place = this.#changes.slice(0, this.#place).filter(isOther).length;
    this.#changes.splice(0, Number.POSITIVE_INFINITY, ...left);
    this.#open = undefined;
    pages.list = list;
    pages.kept.set(name, startOf(list));
    pages.slots[pages.active] = { name, settings: settingsIn(list) };
    this.#touched.delete(subject);
    this.#tell(subject);
  }

  /** The values as they are now were kept: from here on, back means back to these. */
  startHere(subject: string): void {
    this.settle();
    const pages = this.#pagesOf(subject);
    const now = this.settingsOf(subject);
    const values = Object.entries(pages.list.values).map(([id, value]) => [
      id,
      { ...value, start: now[id] ?? value.start },
    ]);
    pages.list = { ...pages.list, values: Object.fromEntries(values) };
    pages.kept.set(startName, now);
    this.#touched.delete(subject);
    this.#tell(subject);
  }

  /** Puts a preset into the active slot, as one change. What fits no value here is left out. */
  load(subject: string, { name, settings }: { name: string; settings: Settings }): void {
    this.settle();
    const to: Record<string, Setting> = {};
    for (const [id, value] of Object.entries(this.listOf(subject).values)) {
      const setting = fitting(value, settings[id]);
      if (setting !== undefined) {
        to[id] = setting;
      }
    }
    this.#pagesOf(subject).kept.set(name, { ...this.settingsOf(subject), ...to });
    this.#record({
      subject,
      words: word("history.preset", { name: titleOfPreset(name) }),
      to,
      name,
    });
  }

  loadStart(subject: string): void {
    this.load(subject, { name: startName, settings: startOf(this.listOf(subject)) });
  }

  /** Makes the other slot the same as the one in use. */
  copyToOther(subject: string): void {
    const slot = this.activeOf(subject);
    this.settle();
    this.#record({
      subject,
      slot: otherSlot[slot],
      words: word("history.copy", { slot }),
      to: this.settingsOf(subject, slot),
      name: this.nameOf(subject, slot),
    });
  }

  activate(subject: string, slot: Slot): void {
    this.settle();
    this.#pagesOf(subject).active = slot;
    this.peek(undefined);
    this.#tell(subject);
  }

  /** The settings in use now, for keepAs. Values may change until the answer comes. */
  sending(subject: string, slot = this.activeOf(subject)): Sent {
    this.settle();
    const { done, ahead } = this.#changesOf(subject, slot);
    return {
      slot,
      settings: this.settingsOf(subject, slot),
      lastBefore: done.at(-1),
      nextThen: ahead[0],
    };
  }

  /** What was sent is saved under this name. Left out, those are the settings in use now. */
  keepAs(subject: string, name: string, sent = this.sending(subject)): void {
    this.#pagesOf(subject).kept.set(name, sent.settings);
    this.#rename(subject, name, sent);
    this.#tell(subject);
  }

  #changesOf(subject: string, slot: Slot): { done: Change[]; ahead: Change[] } {
    const isHere = (change: Change): boolean => change.subject === subject && change.slot === slot;
    return {
      done: this.#changes.slice(0, this.#place).filter(isHere),
      ahead: this.#changes.slice(this.#place).filter(isHere),
    };
  }

  #rename(subject: string, name: string, { slot, lastBefore, nextThen }: Sent): void {
    const { done, ahead } = this.#changesOf(subject, slot);
    const all = [...done, ...ahead];
    if (lastBefore && !all.includes(lastBefore)) {
      return;
    }
    const later = lastBefore ? all.slice(all.indexOf(lastBefore) + 1) : all;
    const isMadeSinceSending = later[0] !== nextThen;
    const named = [lastBefore];
    if (lastBefore) {
      lastBefore.names.after = name;
    }
    for (const change of later) {
      const isSamePreset = change.names.before === change.names.after;
      change.names.before = name;
      if (!isMadeSinceSending || !isSamePreset) {
        break;
      }
      change.names.after = name;
      named.push(change);
    }
    if (named.includes(done.at(-1))) {
      this.#pagesOf(subject).slots[slot].name = name;
    }
  }

  get history(): History {
    return {
      place: this.#place,
      count: this.#changes.length,
      last: this.#changes[this.#place - 1]?.words ?? "",
      next: this.#changes[this.#place]?.words ?? "",
    };
  }

  /** Goes back or forward to a place in the history. Answers with the subject it touched last. */
  goTo(place: number): string | undefined {
    this.settle();
    const target = Math.max(0, Math.min(this.#changes.length, place));
    if (target !== this.#place) {
      this.peek(undefined);
    }
    let touched: string | undefined;
    while (this.#place !== target) {
      const isBack = target < this.#place;
      const change = this.#changes[isBack ? this.#place - 1 : this.#place] as Change;
      this.#place += isBack ? -1 : 1;
      const pages = this.#pagesOf(change.subject);
      pages.active = change.slot;
      pages.slots[change.slot].name = change.names[isBack ? "before" : "after"];
      this.#write(change.subject, change.slot, isBack ? change.from : change.to);
      touched = change.subject;
    }
    return touched;
  }

  #record(given: { subject: string; slot?: Slot; words: string; to: Settings; name?: string }) {
    const { subject, slot = this.activeOf(subject), words, to } = given;
    const before = this.settingsOf(subject, slot);
    const moved = Object.keys(to).filter((id) => to[id] !== before[id]);
    const name = this.nameOf(subject, slot);
    const names = { before: name, after: given.name ?? name };
    if (moved.length === 0) {
      this.#rename(subject, names.after, this.sending(subject, slot));
      this.#tell(subject);
      return undefined;
    }
    this.#pagesOf(subject).slots[slot].name = names.after;
    const change: Change = {
      subject,
      slot,
      words,
      from: Object.fromEntries(moved.map((id) => [id, before[id] as Setting])),
      to: Object.fromEntries(moved.map((id) => [id, to[id] as Setting])),
      names,
    };
    this.#changes.splice(this.#place, Number.POSITIVE_INFINITY, change);
    this.#place = this.#changes.length;
    this.#write(subject, slot, change.to);
    return change;
  }

  #write(subject: string, slot: Slot, settings: Settings): void {
    const held = this.#pagesOf(subject).slots[slot];
    held.settings = { ...held.settings, ...settings };
    const touched = this.#touched.get(subject) ?? new Map<string, Touch>();
    for (const id of Object.keys(settings)) {
      touched.delete(id);
      touched.set(id, { by: this.by, at: Date.now() });
    }
    this.#touched.set(subject, touched);
    this.#tell(subject);
  }

  #tell(subject: string): void {
    for (const listener of this.#listeners) {
      listener(subject);
    }
  }
}
