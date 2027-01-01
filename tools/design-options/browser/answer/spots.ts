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
import { word } from "../strings.ts";
import { lastSpotIn, type openSession } from "./session.ts";

type Tool = typeof InPage;
interface Pointed extends Pick<Spot, "file" | "point"> {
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
  readonly seenAt: (spot: PlaceOfSpot) => SeenAt | undefined;
  readonly goTo: (spot: PlaceOfSpot) => void;
}

const nowhere: SeenAt = { x: 0, y: 0 };
const notOffered = [
  "point",
  "rectangle",
  "ellipse",
  "arrow",
  "pen",
  "wholePage",
  "screenshot",
  "files",
  "details",
];
const settings = () => ({
  commentKinds: Object.fromEntries(meanings.map((one) => [one, word(`spot.${one}`)])),
  controls: Object.fromEntries(notOffered.map((name) => [name, "hidden"])),
});

const placeOf = ({ question, option, file, point, seconds }: PlaceOfSpot) => ({
  question,
  option,
  file,
  point,
  ...(seconds !== undefined && { seconds }),
});

/** The spots of the answer are the comments of screen-feedback. The answer alone keeps them. */
export function openSpots({ plan, session, seenAt, goTo }: Given) {
  const known = new Map<string, { readonly id: number; readonly at: PlaceOfSpot }>();
  const listeners = new Set<() => void>();
  let feedback: Feedback | undefined;
  let waiting: ObjectHere | undefined;

  const pinOf = (shows: string, spot: PlaceOfSpot): ObjectHere => ({
    name: shows,
    place: placeOf(spot),
    box: { ...(seenAt(spot) ?? nowhere), width: 0, height: 0 },
  });
  const adapter: Adapter = {
    objects: {
      hitTest: () => undefined,
      getByName(name, place) {
        const spot = place as unknown as PlaceOfSpot;
        return { ...pinOf(name, spot), isHidden: !seenAt(spot) };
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
      .map(({ id, shows, means, words, ...at }) => {
        const said = { text: words, ...(means && { kind: means }) };
        const comment = commentAtPlace({ name: shows, place: placeOf(at) }, said);
        known.set(comment.id, { id, at });
        return comment;
      });
  }
  const newId = (): number =>
    1 + Math.max(lastSpotIn(session.now), ...[...known.values()].map(({ id }) => id));
  function spotIn(comment: InPage.Comment, { markedPlaceOf, kindOf, textOf }: Tool) {
    const { name: shows, place } = markedPlaceOf(comment) ?? {};
    const { id = newId(), at = place as PlaceOfSpot | undefined } = known.get(comment.id) ?? {};
    if (!at || shows === undefined) {
      return undefined;
    }
    known.set(comment.id, { id, at });
    const { file, point, seconds } = at;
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
    begin(shows: string, spot: PlaceOfSpot): void {
      const pin = pinOf(shows, spot);
      if (feedback) {
        feedback.startComment(pin);
      } else {
        waiting = pin;
      }
    },
    async open(): Promise<void> {
      Reflect.set(globalThis, "screenFeedback", adapter);
      const tool: Tool = await import(new URL(spotsAddress, location.href).href);
      tool.openInPage({
        comments: {
          read: () => commentsIn(session.now, tool),
          keep: (comments) => keep(comments, tool),
          opened(comment) {
            const { place } = tool.markedPlaceOf(comment) ?? {};
            if (place) {
              goTo(place as PlaceOfSpot);
            }
          },
        },
        settings: settings(),
      });
    },
  };
}
