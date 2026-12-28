import { tryStorage } from "../browser-storage.ts";
import { make } from "../dom/element.ts";
import { word } from "../strings.ts";

/** Words that were begun and not sent yet, each under the name of what they are about. */
export interface Drafts {
  draftOf(key: string): string;
  draftKeys(): string[];
  putDraft(key: string, words: string, writtenIn?: HTMLTextAreaElement): void;
  /** These words are saved elsewhere now. What was written after them stays. */
  dropDraft(key: string, words: string): void;
  /** A place to write about one thing. It opens with what was begun there, and keeps every letter. */
  draftField(key: string, given: Readonly<Record<string, string | number>>): HTMLTextAreaElement;
  /** Tells when words were begun or are gone, also across windows; returns a teardown function. */
  watchDrafts(changed: () => void): () => void;
}

/**
 * Kept by the browser itself, so words outlive a reload, a closed window and a stopped program.
 * `place` begins the name of every draft, and tells the drafts of one page from those of another.
 * `tell` is given what the person must know when the browser keeps nothing any more, and "" when it
 * does again.
 */
export function keepDrafts(
  place: string,
  tell: (trouble: string) => void = () => undefined,
): Drafts {
  const nameOf = (key: string): string => place + key;
  const fields = new Set<HTMLTextAreaElement>();
  const onlyHere = new Map<string, string>();
  const watchers: (() => void)[] = [];
  const tellChange = (): void => {
    for (const changed of watchers) {
      changed();
    }
  };
  const hearOtherWindows = ({ key, newValue }: StorageEvent): void => {
    if (key?.startsWith(place)) {
      mirror(key.slice(place.length), newValue ?? "");
      tellChange();
    }
  };

  function mirror(key: string, words: string, writtenIn?: HTMLTextAreaElement): void {
    for (const field of fields) {
      if (field.dataset["draft"] === key && field !== writtenIn) {
        field.value = words;
      }
    }
  }
  const draftOf = (key: string): string =>
    onlyHere.get(key) ?? tryStorage((storage) => storage.getItem(nameOf(key)), null) ?? "";

  function putDraft(key: string, words: string, writtenIn?: HTMLTextAreaElement): void {
    const isChange = (draftOf(key) === "") !== (words === "");
    const isKept = tryStorage((storage) => {
      if (words) {
        storage.setItem(nameOf(key), words);
      } else {
        storage.removeItem(nameOf(key));
      }
      return true;
    }, words === "");
    const wasKept = onlyHere.size === 0;
    if (isKept) {
      onlyHere.delete(key);
    } else {
      onlyHere.set(key, words);
    }
    mirror(key, words, writtenIn);
    if ((onlyHere.size === 0) !== wasKept) {
      tell(wasKept ? word("drafts.notKept") : "");
    }
    if (isChange) {
      tellChange();
    }
  }

  return {
    draftOf,
    draftKeys() {
      const kept = tryStorage((storage) => Object.keys(storage), []);
      const names = kept.filter((name) => name.startsWith(place));
      return [...new Set([...names.map((name) => name.slice(place.length)), ...onlyHere.keys()])];
    },
    putDraft,
    dropDraft(key, words) {
      if (draftOf(key) === words) {
        putDraft(key, "");
      }
    },
    draftField(key, given) {
      const field = make("textarea", {
        rows: 1,
        ...given,
        class: "field",
        "data-draft": key,
        oninput: () => putDraft(key, field.value, field),
      });
      field.value = draftOf(key);
      field.style.setProperty("--rows", String(field.rows));
      for (const older of fields) {
        if (older.dataset["draft"] === key && !older.isConnected) {
          fields.delete(older);
        }
      }
      fields.add(field);
      return field;
    },
    watchDrafts(changed) {
      watchers.push(changed);
      addEventListener("storage", hearOtherWindows);
      return () => {
        const place = watchers.indexOf(changed);
        if (place >= 0) {
          watchers.splice(place, 1);
        }
        if (watchers.length === 0) {
          removeEventListener("storage", hearOtherWindows);
        }
      };
    },
  };
}
