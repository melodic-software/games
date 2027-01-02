import { countBadge, make, say } from "@melodic-software/design-system";

import { newReply } from "#core/annotation.ts";
import {
  type Answers,
  type Missing,
  missingIn,
  progressIn,
  type Settings,
  settingsOnPage,
  skipped,
  stepToGoOn,
  withComments,
  withoutComments,
  withRestSkipped,
  withSaid,
  withTuned,
} from "#core/answering.ts";
import { hasMark } from "#core/compose.ts";
import type { Reply } from "#core/generated/feedback-log.ts";
import type { FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import { isAboutRequest, type RequestThread } from "#core/log.ts";
import { type RequestNow, requestsOpenOn, responsesThatCount } from "#core/request-now.ts";
import { whyNotSent } from "#core/sendable.ts";
import { textOf } from "#core/text.ts";

import { button, quietButton } from "../../keys.ts";
import type { Desk, PanelSlice, SmallForm, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { isHere, urlHere } from "../../surface/describe.ts";
import { conversation } from "./conversation.ts";
import { endedRequests } from "./ended.ts";
import { type Line, linesOf, whatGoesOut } from "./in-words.ts";
import { type KeptAnswers, keepAnswers } from "./kept-answers.ts";
import { hearKeyboard, isTextField } from "./keyboard.ts";
import { lineList } from "./line-list.ts";
import { otherRequests } from "./other-requests.ts";
import { requestsPutAway } from "./put-away.ts";
import { seatsOf } from "./seats.ts";
import { type StepActs, type StepView, stepView } from "./step-view.ts";

type Calls = "useTool" | "keep" | "drop" | "withdraw" | "markRead";
type Phase = "step" | "check" | "sent";
interface Asked {
  readonly now: RequestNow;
  readonly request: FeedbackRequest;
  readonly kept: KeptAnswers;
  at: number;
  returnsToCheck: boolean;
  isBefore: boolean;
  isOpen: boolean;
  known: ReadonlySet<string>;
}

const threadOf = ({ state }: View, id: string): RequestThread | undefined => {
  const thread = state.threads.get(id);
  return thread && isAboutRequest(thread) ? thread : undefined;
};

export const request: PanelSlice<Calls> = (desk: Desk<Calls>) => {
  const { screen, session, drafts, explain, pointAt, expand, focusPanel, toolsToMarkWith } = desk;
  const { offerCommentKinds, offerTools, standSmall, hasReplies } = desk;
  screen.wear(new URL("./request.css", import.meta.url).href);
  let view: View | undefined;
  let asked: Asked | undefined;
  let shownStep: StepView | undefined;
  let drawn = "";
  let drawnRequest: string | undefined;
  let listed = "";
  let trouble = "";
  let isEarlierTold = true;
  const ended = endedRequests(desk);
  const onPage = desk.pageTrial;
  const past = requestsPutAway(session, { redraw: () => view && show(view), turnTo });
  const others = otherRequests(turnTo);

  const title = make("h2", { class: "request-title", tabindex: -1 });
  const about = make("p", { class: "request-about" });
  const place = make("span", { class: "request-place figures" });
  const core = make("div", { class: "request-core" });
  const list = make("div", {});
  const more = make("div", { class: "request-more" });
  const talk = conversation(desk);
  const told = make("p", { class: "told", role: "status" });
  const news = make("p", { class: "unseen", role: "status" });
  const badge = countBadge();
  const back = quietButton(
    { words: word("request.back"), icon: "undo", help: word("request.backHelp") },
    () => moveTo(phaseNow() === "check" ? lastStep() : stepNow() - 1),
  );
  const skip = quietButton(
    { words: word("request.skip"), help: word("request.skipHelp") },
    () => void pass(({ step, answers }) => skipped(step, answers)),
  );
  const askBack = quietButton(
    {
      words: word("request.askBack"),
      help: word(hasReplies ? "request.askBackHelp" : "request.askMakersHelp"),
    },
    () => {
      if (asked) {
        const step = asked.request.steps[stepNow()]?.id;
        const reply = newReply(asked.now.request.id);
        drafts.begin({ item: step === undefined ? reply : { ...reply, "sf:step": step } });
      }
    },
  );
  const name = make("h3", { class: "request-name", tabindex: -1 });
  const rest = make(
    "div",
    { class: "request-rest", id: "request-rest", hidden: true },
    more,
    talk.list,
    make("div", { class: "extras request-keys" }, back, skip, askBack),
  );
  const details = quietButton(
    {
      words: word("request.details"),
      icon: "down",
      class: "collapse",
      help: word("request.detailsHelp"),
    },
    () => {
      const isByKey = details.matches(":focus-visible");
      setOpen(!asked?.isOpen);
      if (isByKey && asked?.isOpen) {
        name.focus();
      }
    },
  );
  details.append(badge.node);
  details.setAttribute("aria-controls", rest.id);
  const nextKey = button(
    { words: word("request.next"), help: word("request.nextHelp") },
    () => void goOn(),
    "small",
  );
  const sendWords = make("span", {});
  const sendKey = button({ words: "", help: word("request.sendHelp") }, () => void send(), "small");
  sendKey.replaceChildren(sendWords);
  const withdrawKey = quietButton(
    { words: word("request.withdraw"), icon: "undo", help: word("request.withdrawHelp") },
    () => void withdraw(),
  );
  const closeKey = quietButton(
    { words: word("request.close"), help: word("request.closeSentHelp") },
    () => void close(),
  );
  const foot = make("div", { class: "request-foot" }, details, nextKey);
  const head = make("div", { class: "request-head" }, make("div", {}, title, about), place);
  const window = word(hasReplies ? "request.window" : "request.windowOfMakers");
  const seats = seatsOf({
    label: window,
    name,
    head,
    front: [news, others.node, talk.newest, core, told],
    rest,
    foot,
  });

  const lastStep = (): number => (asked?.request.steps.length ?? 1) - 1;
  const stepNow = (): number => Math.min(asked?.at ?? 0, lastStep());
  const isShort = (): boolean => lastStep() === 0;
  function phaseNow(): Phase {
    if (asked?.now.isFinished && !asked.kept.hasDraft()) {
      return "sent";
    }
    return !isShort() && asked && asked.at > lastStep() ? "check" : "step";
  }
  const textIn = (comment: string): string => {
    const known = view?.comments.get(comment);
    return known ? textOf(known.comment) : "";
  };
  const numberOf = (comment: string): number | undefined => view?.comments.get(comment)?.number;

  interface Here {
    readonly step: Step;
    readonly answers: Answers;
  }
  const here = (): Here | undefined => {
    const step = asked?.request.steps[stepNow()];
    return asked && step && { step, answers: asked.kept.now() };
  };

  function goQuiet(): void {
    trouble = "";
    isEarlierTold = true;
  }
  function change(answers: Answers): void {
    goQuiet();
    asked?.kept.change(answers);
    refresh();
  }
  const toolWanted = (): string | undefined => {
    const names = toolsToMarkWith().map((tool) => tool.name);
    return asked?.request.tools?.find((one) => names.includes(one)) ?? names[0];
  };
  const acts: StepActs = {
    say: (question, said) => change(withSaid(here()?.answers ?? [], question, said)),
    tune: (value, settings) => change(withTuned(here()?.answers ?? [], value, settings)),
    tell(words) {
      trouble = words;
      refresh();
    },
    goOn() {
      if (!isShort()) {
        void goOn();
        return;
      }
      const missing = missingNow();
      if (missing) {
        demand(missing);
      } else {
        setOpen(false);
      }
    },
    point: () => session.useTool(toolWanted()),
    compare(isBefore) {
      if (asked) {
        asked.isBefore = isBefore;
        refresh();
      }
    },
  };

  function missingNow(): Missing | undefined {
    const now = here();
    return phaseNow() === "step" && now ? missingIn(now.step, now.answers, textIn) : undefined;
  }
  function demand(missing: Missing): void {
    trouble = shownStep?.hintFor(missing) ?? "";
    refresh();
    shownStep?.fieldFor(missing)?.focus();
  }
  function formNow(): SmallForm {
    if (asked?.isOpen) {
      return "open";
    }
    return shownStep?.asksForWords() ? "field" : "closed";
  }
  function setOpen(isOpen: boolean): void {
    if (!asked) {
      return;
    }
    asked.isOpen = isOpen;
    const { activeElement } = seats.root();
    if (!isOpen && [name, rest].some((one) => one.contains(activeElement))) {
      details.focus();
    }
    if (isOpen) {
      expand();
    }
    refresh();
  }
  const moveTo = (step: number): void => {
    if (asked) {
      Object.assign(asked, { at: step, isBefore: false, isOpen: false });
      goQuiet();
      draw();
    }
  };

  const keepOpenComment = async (): Promise<void> => {
    if (drafts.now()) {
      await drafts.add();
    }
  };
  async function goOn(): Promise<void> {
    await keepOpenComment();
    const missing = missingNow();
    if (missing) {
      demand(missing);
    } else {
      await pass(({ step, answers }) => withRestSkipped(step, answers, textIn));
    }
  }
  async function pass(finished: (now: Here) => Answers): Promise<void> {
    const now = here();
    if (!asked || !now) {
      return;
    }
    asked.kept.change(finished(now));
    const isLast = stepNow() === lastStep();
    if (asked.request.send === "at-once" && !isLast && !(await deliver(false))) {
      return;
    }
    const next = asked.returnsToCheck ? lastStep() + 1 : stepNow() + 1;
    moveTo(isShort() ? 0 : next);
  }
  const sendable = (): View["drafts"][number][] =>
    view?.drafts.filter((item) => view && !whyNotSent(item, view.state, view.drafts)) ?? [];
  async function deliver(isFinished: boolean): Promise<boolean> {
    if (!asked || !(isFinished || asked.kept.hasDraft())) {
      return true;
    }
    const response = await asked.kept.finish(isFinished);
    if (response === undefined) {
      return false;
    }
    try {
      await drafts.sendAll(() => [response, ...sendable().map(({ id }) => id)]);
      return true;
    } catch (error) {
      acts.tell(explain(error));
      return false;
    }
  }
  async function send(): Promise<void> {
    await keepOpenComment();
    const missing = missingNow();
    const now = here();
    if (missing || !now) {
      if (missing) {
        demand(missing);
      }
      return;
    }
    if (phaseNow() === "step") {
      asked?.kept.change(withRestSkipped(now.step, now.answers, textIn));
    }
    await deliver(true);
  }
  async function withdraw(): Promise<void> {
    const thread = view && asked && threadOf(view, asked.now.request.id);
    if (!asked || !thread) {
      return;
    }
    const { kept } = asked;
    const answers = kept.now();
    past.keepOpen(thread.request.id);
    try {
      for (const { id } of responsesThatCount(thread)) {
        await session.withdraw(id);
      }
    } catch (error) {
      acts.tell(explain(error));
      return;
    }
    kept.change(answers);
    moveTo(isShort() ? 0 : lastStep() + 1);
  }

  async function close(): Promise<void> {
    const thread = view && asked && threadOf(view, asked.now.request.id);
    if (!thread) {
      return;
    }
    try {
      await past.putAway(thread);
    } catch (error) {
      acts.tell(explain(error));
    }
  }

  function takeComments(now: Asked): void {
    if (!view || phaseNow() === "sent") {
      return;
    }
    const { comments } = view;
    const onPage = [...comments.values()].filter(({ page }) => isHere(page));
    const fresh = onPage.filter(({ comment }) => !now.known.has(comment.id));
    now.known = new Set(onPage.map(({ comment }) => comment.id));
    const before = now.kept.now();
    const kept = withoutComments(before, (id) => !comments.has(id));
    const step = phaseNow() === "step" ? now.request.steps[stepNow()] : undefined;
    const marks = fresh.map(({ comment }) => ({ id: comment.id, isOnPage: hasMark(comment) }));
    const answers = step ? withComments(step, kept, marks) : kept;
    if (JSON.stringify(answers) !== JSON.stringify(before)) {
      now.kept.change(answers);
    }
  }

  function lines({ request: wanted, kept }: Asked): Line[] {
    return linesOf(wanted, kept.now(), numberOf);
  }
  function showLines(next: readonly Line[]): void {
    const words = JSON.stringify(next);
    if (words !== listed) {
      listed = words;
      list.replaceChildren(lineList(next, changeStep));
    }
  }
  function changeStep(step: number): void {
    if (asked) {
      asked.returnsToCheck = true;
      moveTo(step);
    }
  }
  function buildStep(now: Asked): void {
    const at = stepNow();
    const step = now.request.steps[at];
    if (!step) {
      return;
    }
    shownStep = stepView({ screen, request: now.request, step, isFirst: at === 0, acts });
    say(title, shownStep.title);
    say(about, shownStep.about);
    core.replaceChildren(...shownStep.small);
    more.replaceChildren(...shownStep.more);
  }
  function showKeys(phase: Phase): void {
    const isSent = phase === "sent";
    nextKey.disabled = phase !== "step";
    sendKey.disabled = isSent;
    if (isSent) {
      head.append(details);
      foot.replaceChildren();
    } else {
      foot.replaceChildren(details, isShort() ? sendKey : nextKey);
    }
    foot.toggleAttribute("data-sent", isSent);
    back.disabled = !(phase === "check" || (phase === "step" && stepNow() > 0));
    back.hidden = isSent;
    skip.hidden = isSent;
    skip.disabled = phase !== "step";
  }
  function build(now: Asked, phase: Phase): void {
    shownStep = undefined;
    showKeys(phase);
    if (phase === "step") {
      buildStep(now);
    } else if (phase === "check") {
      say(title, word("request.check"));
      say(about, word(hasReplies ? "request.checkMore" : "request.forMakers"));
      more.replaceChildren();
      core.replaceChildren(list, sendKey);
    } else {
      say(title, word("request.sent"));
      core.replaceChildren(withdrawKey, closeKey);
    }
    offerTools(phase === "sent" ? undefined : now.request.tools);
    seats.show(true);
    standSmall(formNow());
    const isNumbered = phase === "step" && !isShort();
    const numbers = { step: stepNow() + 1, all: lastStep() + 1 };
    say(name, now.request.title);
    say(place, isNumbered ? word("request.place", numbers) : "");
    place.title = isNumbered ? word("request.placeHelp", numbers) : "";
    core.classList.toggle("is-list", phase === "check");
    details.title = word(phase === "sent" ? "request.detailsSentHelp" : "request.detailsHelp");
  }
  function focusStep(isOther: boolean): void {
    const field = isOther ? undefined : shownStep?.fieldFor({ is: "everything" });
    (field ?? title).focus({ preventScroll: true });
  }
  function draw(): void {
    if (!asked) {
      return;
    }
    const phase = phaseNow();
    const next = JSON.stringify([asked.now.request.id, phase, phase === "step" && stepNow()]);
    if (next !== drawn) {
      drawn = next;
      const { activeElement } = seats.root();
      const wasHere = seats.holds(activeElement);
      const isOther = drawnRequest !== undefined && drawnRequest !== asked.now.request.id;
      const wasWriting = wasHere && isTextField(activeElement);
      drawnRequest = asked.now.request.id;
      build(asked, phase);
      if (isOther && wasWriting) {
        focusPanel();
      } else if (wasHere) {
        focusStep(isOther);
      }
    }
    refresh();
  }

  const aboutEarlier = (): string => (view && !isEarlierTold ? ended.waitingIn(view) : "");
  function messageNow(goesOut: string): string {
    const now = here();
    const urgent = trouble || aboutEarlier();
    if (urgent || phaseNow() !== "step" || !now || !shownStep) {
      return urgent;
    }
    const missing = missingNow();
    if (missing) {
      return missing.is === "everything" ? "" : shownStep.hintFor(missing);
    }
    if (isShort()) {
      return word("request.goesOut", { what: goesOut });
    }
    const progress = progressIn(now.step, now.answers, textIn);
    return progress.answered < progress.all ? word("request.partly", { ...progress }) : "";
  }
  function showSending(phase: Phase, answers: Answers): string {
    const waiting = sendable();
    const isQuestion = (item: (typeof waiting)[number]): boolean =>
      item.motivation === "replying" && item.target[0] === asked?.now.request.id;
    const questions = waiting.filter(isQuestion).length;
    const comments = waiting.length - questions;
    badge.show(phase === "sent" ? 0 : comments);
    const goesOut = asked ? whatGoesOut(asked.request, answers, { comments, questions }) : "";
    say(
      sendWords,
      phase === "check" ? word("request.sendWhat", { what: goesOut }) : word("request.send"),
    );
    return goesOut;
  }
  function showPlace(now: Asked, step: Step | undefined): void {
    const { target, before } = step ?? {};
    const label = before && word(now.isBefore ? "request.before" : "request.now");
    const { selector, quote, frame } = target ?? {};
    pointAt(
      target && {
        ...(selector !== undefined && { selector }),
        ...(quote !== undefined && { quote }),
        ...(frame !== undefined && { frame }),
        ...(label && { label }),
      },
    );
  }
  function showQuestions({ now: { request: wanted } }: Asked): void {
    const messages = (view && threadOf(view, wanted.id)?.messages) ?? [];
    const isAsked = (item: View["drafts"][number]): item is Reply =>
      item.motivation === "replying" && item.target[0] === wanted.id;
    talk.show(messages, view?.drafts.filter(isAsked) ?? []);
  }
  function refresh(): void {
    if (!asked) {
      return;
    }
    const { request: wanted, kept, at, isBefore, isOpen } = asked;
    const phase = phaseNow();
    const answers = kept.now();
    const step = phase === "step" ? wanted.steps[stepNow()] : undefined;
    const settings: Settings = settingsOnPage(wanted, answers, at);
    shownStep?.show(answers, settings, isBefore);
    onPage.show(wanted, { ...settings, ...(isBefore && step?.before) });
    showPlace(asked, step);
    showQuestions(asked);
    const goesOut = showSending(phase, answers);
    if (phase === "check") {
      showLines(lines(asked));
    } else if (phase === "sent") {
      more.replaceChildren(lineList(lines(asked)));
      say(about, aboutSent(asked));
    }
    about.title = phase === "sent" && hasReplies && isRead(asked) ? word("request.readHelp") : "";
    const canGoOn = missingNow() === undefined;
    nextKey.classList.toggle("go", canGoOn);
    sendKey.classList.toggle("go", canGoOn);
    const form = formNow();
    rest.hidden = form === "closed";
    rest.toggleAttribute("data-field-only", form === "field");
    details.ariaExpanded = String(isOpen);
    standSmall(form);
    about.hidden = about.textContent === "";
    say(told, messageNow(goesOut));
  }
  function aboutSent(now: Asked): string {
    if (!hasReplies) {
      return word("request.forMakers");
    }
    return isRead(now) ? word("request.read") : "";
  }
  const isRead = ({ now }: Asked): boolean => {
    const messages = (view && threadOf(view, now.request.id)?.messages) ?? [];
    return messages.every((one) => one.by === "agent" || one.readAt !== undefined);
  };

  hearKeyboard(seats.all, {
    isAside: () => view?.tool !== undefined || drafts.now() !== undefined,
    close() {
      const isOpen = asked?.isOpen ?? false;
      if (isOpen) {
        setOpen(false);
      }
      return isOpen;
    },
    pick: (index) => shownStep?.pick(index) ?? false,
    compare(isBefore) {
      const compares = shownStep?.compares ?? false;
      if (compares) {
        acts.compare(isBefore);
      }
      return compares;
    },
  });

  function begin(now: RequestNow, stored: Asked["kept"]): Asked {
    const wanted = now.request["sf:request"];
    const comments = [...(view?.comments.keys() ?? [])];
    return {
      now,
      request: wanted,
      kept: stored,
      at: now.isFinished ? wanted.steps.length : stepToGoOn(wanted, stored.now()),
      returnsToCheck: false,
      isBefore: false,
      isOpen: false,
      known: new Set(comments),
    };
  }
  function follow(now: RequestNow, next: View): void {
    const { id } = now.request;
    const stored = next.draftResponses.find(({ target }) => target[0] === id);
    if (asked?.now.request.id === id) {
      asked = Object.assign(asked, { now });
      asked.kept.follow(now.answers, stored);
      return;
    }
    asked?.kept.stop();
    onPage.putBack();
    const kept = keepAnswers({
      session,
      responses: desk.responses,
      request: id,
      failed: (error) => acts.tell(word(error ? "request.changedElsewhere" : "request.notSaved")),
    });
    kept.follow(now.answers, stored);
    asked = begin(now, kept);
    isEarlierTold = now.isFinished;
    offerCommentKinds(asked.request.commentKinds);
    if (!now.isFinished) {
      say(news, `${window}: ${asked.request.title}`);
      expand();
    }
  }
  function leave(): void {
    if (asked) {
      asked.kept.stop();
      onPage.putBack();
      asked = undefined;
      drawn = "";
      drawnRequest = undefined;
      pointAt(undefined);
      offerCommentKinds(undefined);
      offerTools(undefined);
      if (seats.holds(seats.root().activeElement) && !ended.focus()) {
        focusPanel();
      }
      standSmall(undefined);
    }
    seats.show(false);
  }

  const openNow = (next: View): RequestNow[] =>
    past.without(requestsOpenOn(next.state, urlHere()), next);
  function turnTo(request: string): void {
    const now = view && openNow(view).find((one) => one.request.id === request);
    if (view && now) {
      follow(now, view);
      show(view);
    }
  }
  function show(next: View): void {
    view = next;
    const open = openNow(next);
    const now =
      open.find(({ agent }) => asked !== undefined && agent === asked.now.agent) ??
      open.find(({ isFinished }) => !isFinished) ??
      open.at(-1);
    if (!now) {
      ended.show(next, false);
      leave();
      return;
    }
    follow(now, next);
    others.show(open, now, phaseNow() === "sent");
    if (asked) {
      takeComments(asked);
    }
    draw();
    ended.show(next, phaseNow() !== "sent");
  }

  return [ended.front, ...seats.parts(show), ended.aside, past.part];
};
