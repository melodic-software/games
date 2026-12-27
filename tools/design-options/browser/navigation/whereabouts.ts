import type { Place } from "../../core/answer.ts";
import type { openPlaces } from "../../core/navigation.ts";
import type { PlacedOption } from "../../core/plan.ts";

/** The option that a person is at, and the moment at which it is seen. */
export function openWhereabouts(places: ReturnType<typeof openPlaces>) {
  let place = places.begin;
  let moment = places.at(place).question.moments[0]?.id;

  return {
    get place(): Place {
      return place;
    },
    get moment(): string | undefined {
      return moment;
    },
    get now(): PlacedOption {
      return places.at(place);
    },
    enter(at: Place): void {
      if (at.question !== place.question || moment === undefined) {
        moment = places.at(at).question.moments[0]?.id;
      }
      place = at;
    },
    changeOption(at: Place): void {
      place = at;
    },
    showMoment(asked: string): void {
      moment = asked;
    },
    get nextMoment(): string | undefined {
      const { moments } = places.at(place).question;
      const at = moments.findIndex(({ id }) => id === moment);
      return moments[(at + 1) % moments.length]?.id;
    },
  };
}
