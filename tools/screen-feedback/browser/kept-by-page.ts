import type { CommentKinds } from "../core/comment-kinds.ts";
import type { PersonSession } from "../core/contracts.ts";
import { openSettings } from "../core/open-settings.ts";
import { openSession } from "../core/session.ts";
import { type CommentsOfPage, storageOfPage } from "../core/storage-of-page.ts";
import { slicesWithoutReader } from "./slices.ts";
import { localSettings, onSettingsElsewhere } from "./storage/local-settings.ts";
import { type AroundSession, openWithSession } from "./with-session.ts";

interface KindOfPage {
  readonly label: string;
  readonly help?: string;
}
export interface KeptByPage {
  readonly comments: CommentsOfPage;
  /** What a comment can be, by its id. "help" is the tooltip, such as what follows from the choice. */
  readonly commentKinds?: Readonly<Record<string, KindOfPage>>;
}

const labelsOf = (kinds: Readonly<Record<string, KindOfPage>>): CommentKinds =>
  Object.fromEntries(Object.entries(kinds).map(([id, { label }]) => [id, label]));
const notOfThePage = { point: "hidden", details: "hidden", screenshot: "hidden" } as const;

export function openKeptByPage(
  { comments, commentKinds }: KeptByPage,
  around: AroundSession,
): void {
  const settings = openSettings(
    localSettings({
      screenshots: "on-request",
      controls: notOfThePage,
      ...(commentKinds && { commentKinds: labelsOf(commentKinds) }),
    }),
  );
  onSettingsElsewhere(settings.readAgain);
  openWithSession(
    storageOfPage(comments)
      .then((storage) => openSession(storage, settings))
      .then(({ openTab }) => ({ openTab: (closed) => tellsOpened(openTab(closed), comments) })),
    {
      slices: slicesWithoutReader,
      hasReplies: false,
      hasReceiver: false,
      helpOfKind: (kind) => commentKinds?.[kind]?.help,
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
