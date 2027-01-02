import type { Adapter, Feedback, ObjectHere } from "@melodic-software/screen-feedback/adapter.ts";
import type * as InPage from "@melodic-software/screen-feedback/in-page.ts";

import {
  type DesignAnswer,
  isSaid,
  isSamePlace,
  type Meaning,
  meanings,
  optionIn,
  type Place,
  type Spot,
} from "../../core/answer.ts";
import { everyOption, type Plan, spotsAddress } from "../../core/plan.ts";
import { timeOf } from "../media/media-player.ts";
import { word } from "../strings.ts";
import { type Edit, lastSpotIn, type openSession } from "./session.ts";

type Tool = typeof InPage;
interface Pointed extends Pick<Spot, "file" | "shows" | "point"> {
  readonly seconds?: number | undefined;
}
export interface PlaceOfSpot extends Place, Pointed {}
export interface SeenAt {
  readonly x: number;
  readonly y: number;
}
interface Given {
  readonly plan: Plan;
  readonly session: ReturnType<typeof openSession>;
  readonly edit: (change: Edit) => void;
  readonly seenAt: (spot: PlaceOfSpot) => SeenAt | undefined;
  readonly goTo: (file: string, seconds: number) => void;
}

const nowhere: SeenAt = { x: 0, y: 0 };

const anchorOf = ({ question, option, file, shows, point, seconds }: PlaceOfSpot) => ({
  question,
  option,
  file,
  shows,
  point,
  ...(seconds !== undefined && { seconds }),
});

const titleOf = ({ shows, seconds }: PlaceOfSpot): string =>
  seconds === undefined ? shows : word("spot.at", { shows, time: timeOf(seconds) });

/** The spots of the answer are the comments of screen-feedback. The answer alone keeps them. */
export function openSpots({ plan, session, seenAt, goTo }: Given) {
  const known = new Map<string, { readonly id: number; readonly at: PlaceOfSpot }>();
  const listeners = new Set<() => void>();
  let feedback: Feedback | undefined;
  let waiting: ObjectHere | undefined;

  const pinOf = (spot: PlaceOfSpot): ObjectHere => ({
    name: titleOf(spot),
    anchor: anchorOf(spot),
    box: { ...(seenAt(spot) ?? nowhere), width: 0, height: 0 },
  });
  const adapter: Adapter = {
    objects: {
      hitTest: () => undefined,
      getByName(_name, anchor) {
        const spot = anchor as unknown as PlaceOfSpot;
        return { ...pinOf(spot), isHidden: !seenAt(spot) };
      },
    },
    subscribe(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    onReady(next) {
      feedback = next;
      if (waiting) {
        feedback.startComment(waiting);
        waiting = undefined;
      }
    },
  };

  function commentsIn(answer: DesignAnswer, { commentAtPlace }: Tool): readonly InPage.Comment[] {
    return everyOption(plan)
      .flatMap(({ place }) =>
        (optionIn(answer, place)?.spots ?? []).map((spot) => ({ ...place, ...spot })),
      )
      .toSorted((one, other) => one.id - other.id)
      .map(({ id, means, words, ...at }) => {
        const said = { text: words, ...(means && { kind: means }) };
        const comment = commentAtPlace({ name: titleOf(at), anchor: anchorOf(at) }, said);
        known.set(comment.id, { id, at });
        return comment;
      });
  }
  const newId = (): number =>
    1 + Math.max(lastSpotIn(session.now), ...[...known.values()].map(({ id }) => id));
  function spotIn(comment: InPage.Comment, { markedPlaceOf, kindOf, textOf }: Tool) {
    const { anchor } = markedPlaceOf(comment) ?? {};
    const { id = newId(), at = anchor as PlaceOfSpot | undefined } = known.get(comment.id) ?? {};
    if (!at) {
      return undefined;
    }
    known.set(comment.id, { id, at });
    const { file, shows, point, seconds } = at;
    const spot: Spot = {
      id,
      file,
      shows,
      point,
      ...(seconds !== undefined && { seconds }),
      means: (kindOf(comment) as Meaning | undefined) ?? null,
      words: textOf(comment),
    };
    return { at, spot };
  }
  function keep(comments: readonly InPage.Comment[], tool: Tool): void {
    const spots = comments
      .flatMap((comment) => spotIn(comment, tool) ?? [])
      .filter(({ spot }) => isSaid(spot));
    function put(answer: DesignAnswer): void {
      for (const { place } of everyOption(plan)) {
        const own = optionIn(answer, place);
        if (own) {
          own.spots = spots.filter(({ at }) => isSamePlace(at, place)).map(({ spot }) => spot);
        }
      }
    }
    const next = structuredClone(session.now);
    put(next);
    if (JSON.stringify(next) !== JSON.stringify(session.now)) {
      session.write(put);
    }
  }

  return {
    moved(): void {
      for (const changed of listeners) {
        changed();
      }
    },
    begin(spot: PlaceOfSpot): void {
      const pin = pinOf(spot);
      if (feedback) {
        feedback.startComment(pin);
      } else {
        waiting = pin;
      }
    },
    leave: (): void => feedback?.close(),
    async open(): Promise<void> {
      Reflect.set(globalThis, "screenFeedback", adapter);
      const tool: Tool = await import(new URL(spotsAddress, location.href).href);
      tool.openInPage({
        comments: {
          read: () => commentsIn(session.now, tool),
          keep: (comments) => keep(comments, tool),
          opened(comment) {
            const { anchor } = tool.markedPlaceOf(comment) ?? {};
            if (anchor) {
              const { file, seconds = 0 } = anchor as PlaceOfSpot;
              goTo(file, seconds);
            }
          },
        },
        commentKinds: Object.fromEntries(
          meanings.map((one) => [
            one,
            { label: word(`spot.${one}`), help: word(`spot.${one}.follows`) },
          ]),
        ),
      });
    },
  };
}
