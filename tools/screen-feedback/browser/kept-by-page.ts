import type { PersonSession } from "../core/contracts.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import type { Given } from "../core/settings.ts";
import { type CommentsOfPage, storageOfPage } from "../core/storage-of-page.ts";
import { slicesWithoutReader } from "./slices.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { type AroundSession, openWithSession } from "./with-session.ts";

export interface KeptByPage {
  readonly comments: CommentsOfPage;
  readonly settings?: Given;
  readonly version?: string;
}

export function openKeptByPage(
  { comments, settings: given, version }: KeptByPage,
  around: AroundSession,
): void {
  const settings = openSettings(localSettings({ screenshots: "on-request", ...given }));
  onSettingsElsewhere(settings.readAgain);
  openWithSession(
    storageOfPage(comments)
      .then((storage) => openSession(storage, settings))
      .then(({ openTab }) => ({ openTab: (closed) => tellsOpened(openTab(closed), comments) })),
    {
      slices: slicesWithoutReader,
      hasReplies: false,
      hasReceiver: false,
      ...(version !== undefined && { version }),
    },
    around,
  );
}

function tellsOpened(session: PersonSession, { opened }: CommentsOfPage): PersonSession {
  let last: string | undefined;
  return {
    ...session,
    setWriting(edit) {
      session.setWriting(edit);
      const item = edit?.item;
      if (item?.motivation === "commenting" && item.id !== last) {
        opened?.(item);
      }
      last = item?.id;
    },
  };
}
