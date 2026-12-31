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
import { type RequestNow, requestOn, responsesThatCount } from "#core/request-now.ts";
import { whyNotSent } from "#core/sendable.ts";
import { wordsOf } from "#core/words.ts";

import { cap, quietKey } from "../../keys.ts";
import type { Desk, PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { addressHere, isHere } from "../../surface/describe.ts";
import { type Line, linesOf, whatGoesOut } from "./in-words.ts";
import { type KeptAnswers, keepAnswers } from "./kept-answers.ts";
import { showOnPage } from "./page-settings.ts";
import { type StepActs, type StepView, stepView } from "./step-view.ts";

type Calls = "useTool" | "keep" | "drop" | "withdraw";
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

const isWriting = ({ target }: Event): boolean =>
  target instanceof Element &&
  target.matches("textarea, input:not([type='radio'], [type='checkbox'])");
const threadOf = ({ state }: View, id: string): RequestThread | undefined => {
  const thread = state.threads.get(id);
  return thread && isAboutRequest(thread) ? thread : undefined;
};

export const request: PanelSlice<Calls> = (desk: Desk<Calls>) => {
  const { screen, session, drafts, explain, pointAt, unfold, focusPanel, firstTool } = desk;
  screen.wear(new URL("./request.css", import.meta.url).href);
  let view: View | undefined;
  let asked: Asked | undefined;
  let shownStep: StepView | undefined;
  let drawn = "";
  let trouble = "";

  const title = make("h2", { class: "request-title", tabindex: -1 });
  const about = make("p", { class: "request-about" });
  const place = make("span", { class: "request-place figures" });
  const answered = make("p", { class: "answer", role: "status", hidden: true });
  const core = make("div", { class: "request-core" });
  const more = make("div", { class: "request-more" });
  const conversation = make("ul", { class: "said" });
  const told = make("p", { class: "told", role: "status" });
  const news = make("p", { class: "unseen", role: "status" });
  const badge = countBadge();
  const back = quietKey(
    { words: word("request.back"), icon: "back", help: word("request.backHelp") },
    () => moveTo(phaseNow() === "check" ? lastStep() : stepNow() - 1),
  );
  const skip = quietKey(
    { words: word("request.skip"), help: word("request.skipHelp") },
    () => void pass(({ step, answers }) => skipped(step, answers)),
  );
  const question = quietKey({ words: word("request.ask"), help: word("request.askHelp") }, () => {
    if (asked) {
      const step = asked.request.steps[stepNow()]?.id;
      const reply = newReply(asked.now.request.id);
      drafts.begin({ item: step === undefined ? reply : { ...reply, "sf:step": step } });
    }
  });
  const name = make("h3", { class: "request-name" });
  const rest = make(
    "div",
    { class: "request-rest", id: "request-rest", hidden: true },
    name,
    more,
    conversation,
    make("div", { class: "request-keys" }, back, skip, question),
  );
  const details = quietKey(
    {
      words: word("request.details"),
      icon: "down",
      class: "fold",
      help: word("request.detailsHelp"),
    },
    () => setOpen(!asked?.isOpen),
  );
  details.append(badge.node);
  details.setAttribute("aria-controls", rest.id);
  const nextKey = cap(
    { words: word("request.next"), help: word("request.nextHelp") },
    () => void goOn(),
    "small",
  );
  const sendWords = make("span", {});
  const sendKey = cap({ words: "", help: word("request.sendHelp") }, () => void send(), "small");
  sendKey.replaceChildren(sendWords);
  const withdrawKey = quietKey(
    { words: word("request.withdraw"), icon: "undo", help: word("request.withdrawHelp") },
    () => void withdraw(),
  );
  const foot = make("div", { class: "request-foot" }, details, told, nextKey);
  const node = make(
    "section",
    { class: "request", "aria-label": word("request.window"), hidden: true },
    rest,
    make("header", { class: "request-head" }, make("div", {}, title, about), place),
    answered,
    core,
    foot,
    news,
  );

  const lastStep = (): number => (asked?.request.steps.length ?? 1) - 1;
  const stepNow = (): number => Math.min(asked?.at ?? 0, lastStep());
  const isShort = (): boolean => lastStep() === 0;
  function phaseNow(): Phase {
    if (asked?.now.isFinished && !asked.kept.hasUnsent()) {
      return "sent";
    }
    return !isShort() && asked && asked.at > lastStep() ? "check" : "step";
  }
  const wordsIn = (comment: string): string => {
    const known = view?.comments.get(comment);
    return known ? wordsOf(known.comment) : "";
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

  function change(answers: Answers): void {
    trouble = "";
    asked?.kept.change(answers);
    refresh();
  }
  const acts: StepActs = {
    say: (ask, said) => change(withSaid(here()?.answers ?? [], ask, said)),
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
    point: () => session.useTool(asked?.request.tools?.[0] ?? firstTool),
    compare(isBefore) {
      if (asked) {
        asked.isBefore = isBefore;
        refresh();
      }
    },
  };

  function missingNow(): Missing | undefined {
    const now = here();
    return phaseNow() === "step" && now ? missingIn(now.step, now.answers, wordsIn) : undefined;
  }
  function demand(missing: Missing): void {
    const field = missing.is === "words" ? shownStep?.fieldOf(missing.ask) : undefined;
    trouble = shownStep?.hintFor(missing) ?? "";
    if (field) {
      setOpen(true);
      field.focus();
    }
    refresh();
  }
  function setOpen(isOpen: boolean): void {
    if (!asked) {
      return;
    }
    asked.isOpen = isOpen;
    const active = (node.getRootNode() as ShadowRoot).activeElement;
    if (!isOpen && active && rest.contains(active)) {
      details.focus();
    }
    refresh();
  }
  const moveTo = (step: number): void => {
    if (asked) {
      Object.assign(asked, { at: step, isBefore: false, isOpen: false });
      trouble = "";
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
      await pass(({ step, answers }) => withRestSkipped(step, answers, wordsIn));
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
  const sendable = (): View["unsent"][number][] =>
    view?.unsent.filter((item) => view && !whyNotSent(item, view.state, view.unsent)) ?? [];
  async function deliver(isFinished: boolean): Promise<boolean> {
    if (!asked || !(isFinished || asked.kept.hasUnsent())) {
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
      asked?.kept.change(withRestSkipped(now.step, now.answers, wordsIn));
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

  function linesNow(canChange: boolean): HTMLElement {
    const { request: wanted, kept } = asked ?? {};
    const lines = wanted && kept ? linesOf(wanted, kept.now(), numberOf) : [];
    const keyFor = ({ step, name }: Line): HTMLElement => {
      const key = quietKey(
        { words: word("request.change"), help: word("request.changeHelp") },
        () => {
          if (asked) {
            asked.returnsToCheck = true;
            moveTo(step);
          }
        },
      );
      key.ariaLabel = word("request.changeName", { name });
      return key;
    };
    return make(
      "dl",
      { class: "request-lines" },
      ...lines.flatMap((line) => [
        make("dt", {}, line.name),
        make("dd", {}, make("span", {}, line.words), canChange ? keyFor(line) : undefined),
      ]),
    );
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
    foot.replaceChildren(details, told, isShort() ? sendKey : nextKey);
  }
  function build(now: Asked, phase: Phase): void {
    shownStep = undefined;
    if (phase === "step") {
      buildStep(now);
    } else if (phase === "check") {
      say(title, word("request.check"));
      say(about, word("request.checkMore"));
      more.replaceChildren();
      foot.replaceChildren(details, told);
    } else {
      say(title, word("request.sent"));
      core.replaceChildren(withdrawKey);
      foot.replaceChildren(details, told);
    }
    const isNumbered = phase === "step" && !isShort();
    const numbers = { step: stepNow() + 1, all: lastStep() + 1 };
    say(name, now.request.title);
    say(place, isNumbered ? word("request.place", numbers) : "");
    place.title = isNumbered ? word("request.placeHelp", numbers) : "";
    core.classList.toggle("is-list", phase === "check");
    details.title = word(phase === "sent" ? "request.detailsSentHelp" : "request.detailsHelp");
    node.dataset.is = phase;
    back.disabled = !(phase === "check" || (phase === "step" && stepNow() > 0));
    skip.disabled = phase !== "step";
  }
  function draw(): void {
    if (!asked) {
      return;
    }
    const phase = phaseNow();
    const next = JSON.stringify([asked.now.request.id, phase, phase === "step" && stepNow()]);
    if (next !== drawn) {
      drawn = next;
      const { activeElement } = node.getRootNode() as ShadowRoot;
      const wasHere = activeElement !== null && node.contains(activeElement);
      build(asked, phase);
      if (wasHere) {
        title.focus({ preventScroll: true });
      }
    }
    refresh();
  }

  function messageNow(goesOut: string): string {
    const now = here();
    if (trouble || phaseNow() !== "step" || !now || !shownStep) {
      return trouble;
    }
    const missing = missingNow();
    if (missing) {
      return missing.is === "everything" ? "" : shownStep.hintFor(missing);
    }
    if (isShort()) {
      return word("request.goesOut", { what: goesOut });
    }
    const progress = progressIn(now.step, now.answers, wordsIn);
    return progress.answered < progress.all ? word("request.partly", { ...progress }) : "";
  }
  function showSending(phase: Phase, answers: Answers): string {
    const waiting = sendable();
    const isQuestion = (item: (typeof waiting)[number]): boolean =>
      item.motivation === "replying" && item.target[0] === asked?.now.request.id;
    const questions = waiting.filter(isQuestion).length;
    const comments = waiting.length - questions;
    badge.show(comments);
    const goesOut = asked ? whatGoesOut(asked.request, answers, { comments, questions }) : "";
    say(
      sendWords,
      phase === "check" ? word("request.sendWhat", { what: goesOut }) : word("request.send"),
    );
    return goesOut;
  }
  function showPlace(now: Asked, step: Step | undefined): void {
    const { at, before } = step ?? {};
    const label = before && word(now.isBefore ? "request.before" : "request.now");
    const { selector, quote, frame } = at ?? {};
    pointAt(
      at && {
        ...(selector !== undefined && { selector }),
        ...(quote !== undefined && { quote }),
        ...(frame !== undefined && { frame }),
        ...(label && { label }),
      },
    );
  }
  function showQuestions(now: Asked): void {
    const messages = (view && threadOf(view, now.now.request.id)?.messages) ?? [];
    const row = (name: string, words: string, ...keys: HTMLElement[]): HTMLElement =>
      make("li", {}, make("span", {}, make("b", {}, name), words), ...keys);
    const waiting = (view?.unsent ?? []).filter(
      (item): item is Reply =>
        item.motivation === "replying" && item.target[0] === now.now.request.id,
    );
    const said = messages.flatMap((one) => {
      if (one.by === "agent") {
        return [row(word("thread.agent"), wordsOf(one.item))];
      }
      return "body" in one.item ? [row(word("request.asked"), wordsOf(one.item))] : [];
    });
    conversation.replaceChildren(
      ...said,
      ...waiting.map((item) =>
        row(
          word("status.unsent"),
          wordsOf(item),
          quietKey({ words: word("request.change"), help: word("request.reopenHelp") }, () =>
            drafts.begin({ item }),
          ),
        ),
      ),
    );
    conversation.hidden = conversation.childElementCount === 0;
    const last = messages.at(-1);
    const words = last?.by === "agent" ? wordsOf(last.item) : "";
    say(answered, words);
    answered.hidden = words === "";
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
    showOnPage(wanted, { ...settings, ...(isBefore && step?.before) });
    showPlace(asked, step);
    showQuestions(asked);
    const goesOut = showSending(phase, answers);
    if (phase === "check") {
      core.replaceChildren(linesNow(true), sendKey);
    } else if (phase === "sent") {
      more.replaceChildren(linesNow(false));
      say(about, word(isRead(asked) ? "request.read" : "request.onItsWay"));
    }
    const canGoOn = missingNow() === undefined;
    nextKey.classList.toggle("go", canGoOn);
    sendKey.classList.toggle("go", canGoOn);
    rest.hidden = !isOpen;
    details.ariaExpanded = String(isOpen);
    node.toggleAttribute("data-open", isOpen);
    about.hidden = about.textContent === "";
    say(told, messageNow(goesOut));
  }
  const isRead = ({ now }: Asked): boolean => {
    const messages = (view && threadOf(view, now.request.id)?.messages) ?? [];
    return messages.every((one) => one.by === "agent" || one.readAt !== undefined);
  };

  node.addEventListener("keydown", (event) => {
    const isAside = view?.tool !== undefined || drafts.now() !== undefined;
    if (event.key === "Escape" && asked?.isOpen && !isAside) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
    if (isAside || isShortcut || event.repeat || isWriting(event)) {
      return;
    }
    if (event.key.toLowerCase() === "b" && shownStep?.compares) {
      acts.compare(true);
    } else if (/^[1-9]$/.test(event.key) && shownStep?.pick(Number(event.key) - 1)) {
      event.preventDefault();
    }
  });
  const showNowAgain = (): void => {
    if (asked?.isBefore) {
      acts.compare(false);
    }
  };
  node.addEventListener("keyup", ({ key }) => {
    if (key.toLowerCase() === "b") {
      showNowAgain();
    }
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
    const stored = next.unsentResponses.find(({ target }) => target[0] === id);
    if (asked?.now.request.id === id) {
      asked = Object.assign(asked, { now });
      asked.kept.follow(now.answers, stored);
      return;
    }
    asked?.kept.stop();
    const kept = keepAnswers({
      session,
      request: id,
      failed: (error) => acts.tell(word(error ? "request.changedElsewhere" : "request.notKept")),
    });
    kept.follow(now.answers, stored);
    asked = begin(now, kept);
    if (!now.isFinished) {
      say(news, `${word("request.window")}: ${asked.request.title}`);
      unfold();
    }
  }
  function leave(): void {
    if (asked) {
      asked.kept.stop();
      asked = undefined;
      drawn = "";
      pointAt(undefined);
      if (node.contains((node.getRootNode() as ShadowRoot).activeElement)) {
        focusPanel();
      }
    }
    node.hidden = true;
  }

  return {
    node,
    place: "window",
    name: "request",
    icon: "help",
    title: word("request.window"),
    help: word("request.windowHelp"),
    atFirst: "open",
    show(next) {
      view = next;
      const now = requestOn(next.state, addressHere());
      if (!now) {
        leave();
        return;
      }
      follow(now, next);
      if (asked) {
        takeComments(asked);
      }
      node.hidden = false;
      draw();
    },
  };
};
