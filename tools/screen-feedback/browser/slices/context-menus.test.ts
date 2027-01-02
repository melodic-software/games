import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { hasBody, newReply } from "../../core/annotation.ts";
import { passes } from "../../core/comment-list.ts";
import type { FrameMark, PlaceState, SessionState } from "../../core/contracts.ts";
import { claim, page, target } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { emptyState, merge, newestSent, threadIdOf } from "../../core/log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { knownComments } from "../../core/query.ts";
import { shownAfter } from "../../core/session-state.ts";
import { cornersOf, svgOf } from "../../core/shapes.ts";
import { textOf } from "../../core/text.ts";
import type { DocumentSession } from "../../core/wire.ts";
import type { ContextThing } from "../context-menu-of.ts";
import { openDrafts } from "../desk/drafts.ts";
import { picturesAtOnce } from "../desk/fixtures/pictures.ts";
import { marksIn } from "../marks-here.ts";
import { rowsFor } from "../rows-for.ts";
import type { Connection, View } from "../slice.ts";
import { actionToCopy } from "./copy/copy-comment.ts";
import { actionsOnMarks } from "./marks/actions-on-marks.ts";
import { actionToSendAll } from "./send/action-to-send-all.ts";
import { actionsOnComment } from "./thread/actions-on-comment.ts";
import { actionsToUndo } from "./undo/actions-to-undo.ts";

Object.defineProperty(globalThis, "location", { value: new URL(page) });
const copied: string[] = [];
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: async (text: string) => void copied.push(text) },
});
const anchor = { getBoundingClientRect: () => ({}) as DOMRect };
const turns = 12;
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < turns; turn += 1) {
    await setImmediate();
  }
};
const markAt = (number: number, isJoining: boolean): FrameMark => ({
  mark: { target: target(number) },
  gesture: { isJoining },
  box: { x: 0, y: 0, width: 9, height: 9 },
  path: "",
  from: { x: 0, y: 0, scale: 1 },
});
const placeOf = (one: string): PlaceState => {
  const number = Number(one.slice(-2));
  const states = { 1: "hidden", 2: "gone" } as const;
  return number % 10 === 1 || number % 10 === 2 ? states[(number % 10) as 1 | 2] : "shown";
};

const onPage = { about: "page", id: "" } as const;
const sendableIn = ({ drafts, comments }: Pick<View, "drafts" | "comments">): string[] =>
  drafts
    .filter((one) =>
      one.motivation === "commenting"
        ? textOf(one) !== "" || one.target.some(({ selector }) => selector)
        : textOf(one) !== "" &&
          comments.get(threadIdOf(one))?.thread?.comment["sf:status"] !== "withdrawn",
    )
    .map(({ id }) => id);

async function openStage() {
  const { openTab, agent } = await openWithOneTab(memoryStorage());
  const tab = openTab();
  let connection: Connection = "connected";
  let back = Promise.withResolvers<void>();
  let onTheWay: Promise<void> | undefined;
  const passed: unknown[] = [];
  let unsaved: unknown;
  const overWire =
    <Given extends unknown[]>(act: (...given: Given) => Promise<void>) =>
    async (...given: Given): Promise<void> => {
      await (connection === "connected" || back.promise);
      await act(...given);
    };
  let shown: SessionState | undefined;
  const stateNow = () => shown ?? assert.fail("The window was told nothing.");
  const log = () => merge(emptyState, stateNow().events);
  const written = (): (Comment | Reply)[] => stateNow().drafts.filter(hasBody);
  const session: Pick<DocumentSession, "keep" | "drop" | "keepFile" | "send"> &
    Pick<DocumentSession, "setWriting" | "setUnsaved" | "withdraw" | "pass" | "hide"> = {
    keep: overWire(tab.keep),
    drop: overWire(tab.drop),
    keepFile: overWire(async (one: string, { name, content }) =>
      tab.keepFile({ id: one, name, content: (await content).stream() }),
    ),
    send: overWire(async (ids) => {
      await onTheWay;
      await tab.send(ids);
    }),
    withdraw: overWire(tab.withdraw),
    setWriting: tab.setWriting,
    setUnsaved(items): void {
      unsaved = items;
      tab.setUnsaved(items);
    },
    hide: tab.hide,
    pass: (push) => void passed.push(push),
  };
  const drafts = openDrafts({
    session,
    pictures: picturesAtOnce,
    kept: (one) => written().find((item) => item.id === one),
    sent: (item) => newestSent(log(), item),
    connection: () => connection,
    explain: String,
    changed: () => undefined,
  });
  tab.open((push) => {
    shown = push.type === "session-state" ? push.sessionState : shown && shownAfter(shown, push);
    if (push.type !== "session-state") {
      drafts.follow();
    }
  }, new AbortController().signal);
  function view(): View {
    const { drafts: all, ...others } = stateNow();
    const state = log();
    const comments = knownComments({ state, ...others, drafts: all });
    const targets = [
      ...[...comments.values()].map(({ comment }) => comment),
      ...[drafts.now()?.item ?? []].flat(),
    ].flatMap((item) => (item.motivation === "commenting" ? item.target : []));
    const places = Object.fromEntries(
      targets.filter(({ selector }) => selector).map((one) => [one.id, placeOf(one.id)]),
    );
    return {
      ...others,
      drafts: written(),
      draftResponses: [],
      state,
      comments,
      places,
      connection,
    };
  }
  const trouble: string[] = [];
  const desk = {
    drafts,
    session,
    keepSetting: tab.set,
    openThread(one: string): void {
      const known = view().comments.get(one);
      drafts.begin({ item: known?.drafts.at(-1) ?? newReply(one) });
    },
    edit(one: string): void {
      const { comment } = view().comments.get(one) ?? {};
      if (comment) {
        drafts.begin({ item: comment });
      }
    },
    tellTrouble: (words: string) => void (words && trouble.push(words)),
    tellDone: () => undefined,
    explain: String,
    sendAll: (): void => void drafts.sendAll(() => sendableIn(view())),
  };
  const actions = [
    ...actionsOnMarks(desk),
    actionToCopy(desk),
    ...actionsOnComment(desk),
    ...actionsToUndo(desk),
    actionToSendAll(desk),
  ];
  const rowsOn = (thing: ContextThing) => rowsFor(actions, thing, view(), anchor);
  const things = (): ContextThing[] => {
    const { item } = drafts.now() ?? {};
    const comments = [...view().comments.values()].map(({ comment }) => comment);
    const own = item?.motivation === "commenting" ? [item] : [];
    const all = new Map([...comments, ...own].map((one) => [one.id, one]));
    const othersThan = (id: string): string[] => [...all.keys()].filter((one) => one !== id);
    return [
      onPage,
      ...comments.map((one) => ({ about: "comment", id: one.id }) as const),
      ...[...all.values()].flatMap(({ id, target }) =>
        target
          .filter(({ selector }) => selector)
          .map((mark) => ({ about: "mark", id, target: mark.id, others: othersThan(id) }) as const),
      ),
    ];
  };
  return {
    filter: tab.filter,
    drafts,
    desk,
    view,
    things,
    rowsOn,
    trouble,
    words: (thing: ContextThing) => rowsOn(thing).map((row) => row.words),
    seen: () =>
      JSON.stringify([
        drafts.now()?.item,
        unsaved,
        stateNow().drafts,
        stateNow().events,
        stateNow().hiddenComments,
        stateNow().settings,
        passed.length,
        copied.length,
      ]),
    async answer(status: "in-progress" | "done" | "question" | "declined"): Promise<void> {
      const [batch] = agent.waiting();
      if (batch) {
        await agent.acknowledge(batch.id);
      }
      const [known] = [...view().comments.values()].filter(({ status: now }) => now === "read");
      if (known) {
        await agent.reply([{ comment: known.comment.id, status, text: "So?" }]);
      }
    },
    async showCallout(): Promise<void> {
      await agent.showCallouts(page, [claim("Too narrow")]);
    },
    async readMail(): Promise<void> {
      for (const batch of agent.waiting()) {
        await agent.acknowledge(batch.id);
      }
    },
    sendForEver(): void {
      onTheWay = new Promise(() => undefined);
      void drafts.send();
    },
    lose(): void {
      connection = "reconnecting";
    },
    connect(): void {
      connection = "connected";
      back.resolve();
      back = Promise.withResolvers();
    },
  };
}
type Stage = Awaited<ReturnType<typeof openStage>>;

const commentWithMarks =
  (...numbers: readonly number[]) =>
  async ({ drafts }: Stage): Promise<void> => {
    for (const number of numbers) {
      drafts.mark(markAt(number, true));
    }
    drafts.write("Wider");
    await settled();
  };
const send = async ({ drafts }: Stage): Promise<void> => {
  await drafts.send();
  await settled();
};
const close = async ({ drafts }: Stage): Promise<void> => {
  await drafts.close();
  await settled();
};
const deleteFirst: Step = ({ drafts, view }) => drafts.deleteDraft([...view().drafts][0]?.id);
const openFirst = async ({ desk, view }: Stage): Promise<void> => {
  desk.openThread([...view().comments.keys()][0] ?? assert.fail("No comment"));
  await settled();
};
const answer =
  (status: Parameters<Stage["answer"]>[0]) =>
  async (stage: Stage): Promise<void> => {
    await stage.answer(status);
    await settled();
  };

const [open, show, hide, copy] = ["Open", "Show the place", "Hide this mark", "Copy as text"];
const ofSent = [open, "Edit", hide, copy, "Withdraw"];
const ofDraft = [open, "Send now", hide, copy, "Delete"];
type Step = (stage: Stage) => void | Promise<void>;
const seeAll: Step = ({ filter }) => filter("all");
const table: readonly (readonly [
  state: string,
  steps: readonly Step[],
  onMark: readonly string[],
  inList?: readonly string[],
])[] = [
  ["a mark just put down", [({ drafts }) => drafts.mark(markAt(5, false))], [hide, "Delete"]],
  [
    "a drawing just put down, which is kept without words",
    [
      async ({ drafts }) => {
        const box = cornersOf({ x: 0, y: 0 }, { x: 9, y: 9 });
        const size = { width: 9, height: 9 };
        const value = svgOf({ kind: "rectangle", points: box, size });
        drafts.mark({
          ...markAt(5, false),
          mark: {
            target: {
              ...target(5),
              selector: [
                { type: "CssSelector", value: "main", refinedBy: { type: "SvgSelector", value } },
              ],
            },
          },
        });
        await settled();
      },
    ],
    [hide, copy, "Delete"],
    [show, hide, copy, "Delete"],
  ],
  [
    "a draft that is open",
    [commentWithMarks(5)],
    ["Send now", hide, copy, "Delete"],
    ["Send now", show, hide, copy, "Delete"],
  ],
  [
    "a draft",
    [commentWithMarks(5), close],
    ofDraft,
    [open, "Send now", show, hide, copy, "Delete"],
  ],
  [
    "a mark of several",
    [commentWithMarks(5, 6), close],
    [open, "Send now", "Hide these marks", copy, "Delete this mark", "Delete comment"],
    [open, "Send now", show, "Hide these marks", copy, "Delete"],
  ],
  [
    "a draft without words that was added",
    [({ drafts }) => drafts.mark(markAt(5, false)), ({ drafts }) => void drafts.add()],
    [open, hide, copy, "Delete"],
  ],
  ["sent", [commentWithMarks(5), send], ofSent, [open, "Edit", show, hide, copy, "Withdraw"]],
  ["read", [commentWithMarks(5), send, ({ readMail }) => readMail()], ofSent],
  ["in progress", [commentWithMarks(5), send, answer("in-progress")], ofSent],
  ["done", [commentWithMarks(5), send, answer("done"), seeAll], ofSent],
  ["declined", [commentWithMarks(5), send, answer("declined"), seeAll], ofSent],
  [
    "a question of the agent",
    [commentWithMarks(5), send, answer("question")],
    ["Reply", "Edit", hide, copy, "Withdraw"],
  ],
  ["sent and open", [commentWithMarks(5), send, openFirst], ["Edit", hide, copy, "Withdraw"]],
  [
    "sent and open to edit",
    [
      commentWithMarks(5),
      send,
      ({ desk, view }) => desk.edit([...view().comments.keys()][0] ?? ""),
    ],
    [hide, copy, "Withdraw"],
  ],
  [
    "sent, with a draft of a reply",
    [commentWithMarks(5), send, openFirst, ({ drafts }) => drafts.write("Too"), settled, close],
    [open, "Send now", hide, copy, "Delete draft"],
  ],
  [
    "withdrawn, with a draft of a reply",
    [
      commentWithMarks(5),
      send,
      seeAll,
      ({ desk, view }) => desk.session.withdraw([...view().comments.keys()][0] ?? ""),
      openFirst,
      ({ drafts }) => drafts.write("Too"),
      settled,
      close,
    ],
    [open, hide, copy, "Delete draft"],
  ],
  [
    "withdrawn",
    [
      commentWithMarks(5),
      send,
      seeAll,
      ({ desk, view }) => desk.session.withdraw([...view().comments.keys()][0] ?? ""),
    ],
    [hide, copy],
    [show, hide, copy],
  ],
  [
    "hidden",
    [
      commentWithMarks(5),
      close,
      ({ desk, view }) => desk.session.hide([...view().comments.keys()]),
    ],
    [open, "Send now", "Show this mark", copy, "Delete"],
  ],
  [
    "out of view",
    [commentWithMarks(11), close],
    [open, "Send now", copy, "Delete"],
    [open, "Send now", show, copy, "Delete"],
  ],
  [
    "without its place",
    [commentWithMarks(12), close],
    [open, "Send now", copy, "Delete"],
    [open, "Send now", copy, "Delete"],
  ],
  [
    "a draft without a connection",
    [commentWithMarks(5), close, ({ lose }) => lose()],
    [open, hide, copy],
    [open, hide, copy],
  ],
  [
    "a new mark without a connection",
    [({ lose }) => lose(), ({ drafts }) => drafts.mark(markAt(5, false))],
    [hide, "Delete"],
  ],
  [
    "sent, without a connection",
    [commentWithMarks(5), send, ({ lose }) => lose()],
    [open, "Edit", hide, copy],
  ],
  [
    "a draft on its way",
    [commentWithMarks(5), ({ sendForEver }) => sendForEver()],
    [open, hide, copy],
  ],
];
for (const [state, steps, onMark, inList] of table) {
  test(`the menu of a comment that is: ${state}`, async () => {
    const stage = await openStage();
    for (const step of steps) {
      await step(stage);
      await settled();
    }
    const mark = stage.things().find(({ about }) => about === "mark") ?? assert.fail("No mark");
    assert.deepEqual(stage.words(mark), onMark);
    if (inList) {
      assert.deepEqual(stage.words({ about: "comment", id: mark.id }), inList);
    }
  });
}

type PageState = readonly [state: string, steps: readonly Step[], rows: readonly string[]];
const undoIt: Step = ({ drafts }) => drafts.undo();
const pageStates: readonly PageState[] = [
  ["that has no comment", [], []],
  ["that has a draft", [commentWithMarks(5), close], ["Send all", "Hide marks", "Undo"]],
  ["that has a draft that is open", [commentWithMarks(5)], ["Send all", "Undo"]],
  [
    "that has a draft without words",
    [({ drafts }) => drafts.mark(markAt(5, false)), ({ drafts }) => void drafts.add()],
    ["Send all", "Hide marks", "Undo"],
  ],
  ["that has a sent comment", [commentWithMarks(5), send], ["Hide marks"]],
  [
    "whose marks are hidden",
    [commentWithMarks(5), send, ({ desk }) => void desk.keepSetting("marks", false)],
    ["Show marks"],
  ],
  [
    "whose only comment hides its marks",
    [commentWithMarks(5), send, ({ desk, view }) => desk.session.hide([...view().comments.keys()])],
    [],
  ],
  ["whose only comment the filter leaves out", [commentWithMarks(5), send, answer("done")], []],
  ["whose only mark is out of view", [commentWithMarks(11), send], []],
  ["whose only mark has lost its place", [commentWithMarks(12), send], []],
  [
    "without a connection",
    [commentWithMarks(5), close, ({ lose }) => lose()],
    ["Hide marks", "Undo"],
  ],
  [
    "whose draft is on its way",
    [commentWithMarks(5), ({ sendForEver }) => sendForEver()],
    ["Hide marks", "Undo"],
  ],
  [
    "whose only draft says nothing any more",
    [commentWithMarks(5), ({ drafts }) => drafts.undo(), ({ drafts }) => drafts.write("")],
    ["Redo"],
  ],
  ["that has only a callout", [({ showCallout }) => showCallout()], ["Hide marks"]],
  [
    "whose mark cannot be undone now, for it is stored and the connection is lost",
    [
      ({ drafts }) => drafts.mark(markAt(5, false)),
      ({ drafts }) => void drafts.add(),
      ({ lose }) => lose(),
    ],
    ["Hide marks"],
  ],
  [
    "where a deletion cannot be redone now, for the draft is stored and the connection is lost",
    [commentWithMarks(5), close, deleteFirst, undoIt, ({ lose }) => lose()],
    ["Hide marks", "Undo"],
  ],
  [
    "whose draft was deleted",
    [commentWithMarks(5), ({ drafts }) => drafts.deleteDraft()],
    ["Undo"],
  ],
  [
    "whose draft came back",
    [commentWithMarks(5), close, deleteFirst, undoIt],
    ["Send all", "Hide marks", "Undo", "Redo"],
  ],
];
for (const [state, steps, rows] of pageStates) {
  test(`the menu of a page ${state}`, async () => {
    const stage = await openStage();
    for (const step of steps) {
      await step(stage);
      await settled();
    }
    assert.deepEqual(stage.words(onPage), rows);
  });
}

const atOnePoint: readonly (readonly [
  other: string,
  steps: readonly Step[],
  rows: readonly string[],
])[] = [
  ["a draft", [], ["Open", "Open comment 2"]],
  ["open", [({ desk, view }) => desk.openThread([...view().comments.keys()][1] ?? "")], ["Open"]],
  [
    "withdrawn",
    [
      ({ desk, view }) => desk.openThread([...view().comments.keys()][1] ?? ""),
      send,
      seeAll,
      ({ desk, view }) => desk.session.withdraw([...view().comments.keys()][1] ?? ""),
    ],
    ["Open"],
  ],
];
for (const [other, steps, rows] of atOnePoint) {
  test(`a mark over another one, whose comment is ${other}`, async () => {
    const stage = await openStage();
    for (const step of [commentWithMarks(5), close, commentWithMarks(6), close, ...steps]) {
      await step(stage);
      await settled();
    }
    const mark = stage.things().find(({ about }) => about === "mark") ?? assert.fail("No mark");
    const menu = stage.rowsOn(mark);
    assert.deepEqual(
      menu.map((row) => row.words).filter((words) => words.startsWith("Open")),
      rows,
    );
    const second = menu.find(({ words }) => words === "Open comment 2");
    if (second) {
      second.choose();
      await settled();
      const opened = stage.drafts.now()?.item;
      assert.equal(opened && threadIdOf(opened), mark.others?.[0]);
    }
  });
}

const rowsByState = {
  new: [hide, "Delete"],
  draft: [open, "Send now", show, hide, copy, "Delete"],
  sent: [open, "Edit", show, hide, copy, "Withdraw"],
  question: ["Reply", "Edit", show, hide, copy, "Withdraw"],
  answering: [open, "Send now", show, hide, copy, "Delete draft"],
  withdrawn: [show, hide, copy],
} as const;
function stateOf({ id: one }: ContextThing, { view, drafts }: Stage): keyof typeof rowsByState {
  const known = view().comments.get(one);
  const { item } = drafts.now() ?? {};
  const isWritten = item !== undefined && threadIdOf(item) === one && drafts.isDraft();
  if (!known) {
    return "new";
  }
  if (isWritten || known.drafts.length > 0) {
    return known.thread ? "answering" : "draft";
  }
  const status = known.status === "draft" ? "sent" : known.status;
  return status === "withdrawn" || status === "question" ? status : "sent";
}
function factsOf(thing: ContextThing, { view, drafts }: Stage) {
  const { comments, settings, connection, filter, lastRead } = view();
  const known = comments.get(thing.id);
  const opened = drafts.now()?.item;
  const own = opened && threadIdOf(opened) === thing.id ? opened : undefined;
  const ownComment = own?.motivation === "commenting" ? own : undefined;
  const draft = own && drafts.isDraft() ? own : known?.drafts.at(-1);
  const marks = ((ownComment ?? known?.comment)?.target ?? []).filter(({ selector }) => selector);
  const places = marks.map((one) => placeOf(one.id));
  const isListed = known !== undefined && settings.now.marks && passes(filter, known, lastRead);
  return {
    isOpen: own !== undefined,
    isEdited: ownComment !== undefined,
    isLost: connection !== "connected",
    isStored: known !== undefined,
    isEmpty: draft !== undefined && textOf(draft) === "",
    isForNobody:
      draft?.motivation === "replying" && known?.thread?.comment["sf:status"] === "withdrawn",
    hasPlace: known?.comment.target.some(({ id, selector }) => selector && placeOf(id) !== "gone"),
    drawn: isListed || own ? places.filter((one) => one === "shown").length : 0,
    isOneOfSeveral:
      thing.about === "mark" &&
      draft?.motivation === "commenting" &&
      draft.target.length > 1 &&
      draft.target.some((one) => one.id === thing.target),
  };
}
type Facts = ReturnType<typeof factsOf>;
const exceptions: readonly (readonly [
  rows: readonly string[],
  isRuledOut: (facts: Facts, about: ContextThing["about"]) => boolean,
])[] = [
  [[open, "Reply"], ({ isOpen }) => isOpen],
  [["Edit"], ({ isEdited }) => isEdited],
  [["Send now"], ({ isEmpty, isForNobody, isLost }) => isEmpty || isForNobody || isLost],
  [[show], ({ hasPlace, isLost }, about) => about === "mark" || !hasPlace || isLost],
  [[hide], ({ drawn }) => drawn === 0],
  [["Withdraw", "Delete draft"], ({ isLost }) => isLost],
  [["Delete"], ({ isLost, isStored }) => isLost && isStored],
  [
    ["Delete this mark"],
    ({ isOneOfSeveral, isLost, isOpen }) => !isOneOfSeveral || (isLost && !isOpen),
  ],
];
function drawnIf(marks: boolean, { view }: Stage): string {
  const now = view();
  const settings = { ...now.settings, now: { ...now.settings.now, marks } };
  return marksIn(undefined, { ...now, settings })
    .filter(({ isHidden, target: { id } }) => !isHidden && now.places[id] === "shown")
    .map(({ target: { id } }) => id)
    .join();
}
function rowsOfPage(stage: Stage): string[] {
  const { connection, settings, drafts } = stage.view();
  const isFree = (id: string): boolean => !stage.drafts.isBeingSent(id);
  const canSend = connection === "connected" && sendableIn(stage.view()).some(isFree);
  return [
    ...(canSend && drafts.length > 0 ? ["Send all"] : []),
    ...(drawnIf(true, stage) === drawnIf(false, stage)
      ? []
      : [settings.now.marks ? "Hide marks" : "Show marks"]),
    ...(stage.drafts.canUndo() ? ["Undo"] : []),
    ...(stage.drafts.canRedo() ? ["Redo"] : []),
  ];
}
function rowsOfOthers({ others = [] }: ContextThing, { view, drafts }: Stage): string[] {
  const { item } = drafts.now() ?? {};
  return others.flatMap((id) => {
    const { number, status } = view().comments.get(id) ?? {};
    const isOpen = item !== undefined && threadIdOf(item) === id;
    return status === undefined || status === "withdrawn" || isOpen
      ? []
      : [`Open comment ${number}`];
  });
}
function rowsInTable(thing: ContextThing, stage: Stage): string[] {
  if (thing.about === "page") {
    return rowsOfPage(stage);
  }
  const facts = factsOf(thing, stage);
  const turned = stage.view().hiddenComments.includes(thing.id) ? "Show" : "Hide";
  const inWords = new Map([
    [hide, `${turned} ${facts.drawn === 1 ? "this mark" : "these marks"}`],
    ["Delete", facts.isOneOfSeveral ? "Delete comment" : "Delete"],
  ]);
  const rows = rowsByState[stateOf(thing, stage)]
    .flatMap((row) => (row.startsWith("Delete") ? ["Delete this mark", row] : [row]))
    .filter(
      (row) =>
        !exceptions.some(
          ([rows, isRuledOut]) => rows.includes(row) && isRuledOut(facts, thing.about),
        ),
    )
    .map((row) => inWords.get(row) ?? row);
  const first = rows.filter((row) => row === open || row === "Reply");
  return [...first, ...rowsOfOthers(thing, stage), ...rows.slice(first.length)];
}

const nth = ({ view }: Stage, number: number): string | undefined => {
  const all = [...view().comments.keys()];
  return all[number % Math.max(1, all.length)];
};
const ofNth =
  (act: (stage: Stage, comment: string) => unknown) =>
  (number: number): Step =>
  (stage) => {
    const comment = nth(stage, number);
    return comment === undefined ? undefined : void act(stage, comment);
  };
const acts = {
  mark:
    (number: number): Step =>
    ({ drafts }) =>
      drafts.mark(markAt(20 + number, false)),
  join:
    (number: number): Step =>
    ({ drafts }) =>
      drafts.mark(markAt(20 + number, true)),
  write:
    (number: number): Step =>
    ({ drafts }) =>
      drafts.write(`Wider ${number}`),
  erase:
    (): Step =>
    ({ drafts }) =>
      drafts.write(""),
  close:
    (): Step =>
    ({ drafts }) =>
      void drafts.close(),
  dismiss:
    (): Step =>
    ({ drafts }) =>
      drafts.dismiss(),
  add:
    (): Step =>
    ({ drafts }) =>
      void drafts.add(),
  send:
    (): Step =>
    ({ drafts }) =>
      void drafts.send(),
  undo:
    (): Step =>
    ({ drafts }) =>
      void drafts.undo(),
  redo:
    (): Step =>
    ({ drafts }) =>
      void drafts.redo(),
  open: ofNth(({ desk }, one) => desk.openThread(one)),
  edit: ofNth(({ desk }, one) => desk.edit(one)),
  withdraw: ofNth(({ desk }, one) => desk.session.withdraw(one).catch(() => undefined)),
  hide: ofNth(({ desk }, one) => desk.session.hide([one])),
  marks:
    (number: number): Step =>
    ({ desk }) =>
      void desk.keepSetting("marks", number % 2 === 0),
  filter:
    (number: number): Step =>
    ({ filter }) =>
      filter(number % 2 === 0 ? "all" : "open"),
  answer: (number: number): Step => answer(number % 2 === 0 ? "question" : "in-progress"),
  lose:
    (): Step =>
    ({ lose }) =>
      lose(),
  connect:
    (): Step =>
    ({ connect }) =>
      connect(),
} as const satisfies Record<string, (number: number) => Step>;
const names = Object.keys(acts) as (keyof typeof acts)[];
const sequence = fc.array(fc.tuple(fc.constantFrom(...names), fc.nat(9)), { maxLength: 14 });
async function after(steps: readonly [keyof typeof acts, number][]): Promise<Stage> {
  const stage = await openStage();
  for (const [name, number] of steps) {
    await acts[name](number)(stage);
    await settled();
  }
  return stage;
}
const runs = 400;

test("whatever happened before, a menu has the rows of the table, and is never empty", async () => {
  await fc.assert(
    fc.asyncProperty(sequence, async (steps) => {
      const stage = await after(steps);
      for (const thing of stage.things()) {
        const rows = stage.rowsOn(thing);
        const words = rows.map((row) => row.words);
        assert.deepEqual(words, rowsInTable(thing, stage));
        assert.deepEqual(
          rows.filter(({ isApart }) => isApart).map((row) => row.words),
          words.filter((one) => /^(Delete|Withdraw)/.test(one)).slice(0, 1),
        );
        assert.ok(words.length > 0 || thing.about === "page");
      }
    }),
    { numRuns: runs },
  );
});

const heldIn = ({ drafts, view }: Stage): unknown =>
  Object.fromEntries(
    [...new Map([...view().drafts, drafts.now()?.item ?? []].flat().map((one) => [one.id, one]))]
      .filter(([, item]) => item.motivation === "commenting" || textOf(item) !== "")
      .map(([one, item]) => [
        one,
        textOf(item),
        item.target.map((mark) => (typeof mark === "string" ? mark : mark.id)),
      ]),
  );
test("whatever happened before, each row changes something, and Undo takes a deletion back", async () => {
  await fc.assert(
    fc.asyncProperty(sequence, fc.nat(), fc.nat(), async (steps, ofThings, ofRows) => {
      const stage = await after(steps);
      const things = stage.things();
      const thing = things[ofThings % Math.max(1, things.length)];
      const rows = thing ? stage.rowsOn(thing) : [];
      const row = rows[ofRows % Math.max(1, rows.length)];
      if (!row) {
        return;
      }
      const [seen, held] = [stage.seen(), heldIn(stage)];
      row.choose();
      await settled();
      assert.notEqual(stage.seen(), seen, `"${row.words}" changes nothing`);
      assert.deepEqual(stage.trouble, []);
      if (row.words.startsWith("Delete")) {
        assert.ok(stage.drafts.lastDeletion(), "Undo is not offered");
        await stage.drafts.undo();
        await settled();
        assert.deepEqual(heldIn(stage), held);
      }
    }),
    { numRuns: runs },
  );
});
