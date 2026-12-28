import type { MultiViewBrief } from "../generated/multi-view-brief.ts";
import type { MultiViewSelection } from "../generated/multi-view-selection.ts";

interface Sources {
  readonly brief: MultiViewBrief;
  readonly subject: string;
  readonly chosen?: MultiViewSelection;
  readonly pictures?: Readonly<Record<string, string>>;
  readonly add?: string;
}
export interface ViewPlan {
  readonly view: string;
  readonly shape: string;
  readonly words: string;
  readonly pictures: readonly {
    readonly name: string;
    readonly file: string;
    readonly mirrored: boolean;
  }[];
}
type Named<Value> = Readonly<Record<string, Value>> | undefined;

function find<Value>(name: string, places: readonly Named<Value>[]): Value | undefined {
  const place = places.find((one) => one && Object.hasOwn(one, name));
  return place?.[name];
}

function pick<Value>(name: string, place: Readonly<Record<string, Value>>, kind: string): Value {
  const known = Object.keys(place).join(", ");
  return find(name, [place]) ?? refuse(`The brief has no ${kind} ${name}. It has: ${known}.`);
}

function refuse(message: string): never {
  throw Object.assign(new Error(message), { exitCode: 2 });
}

/** Everything that a maker is asked for one view. Refuses a gap, so that nobody paints it. */
export function planView(view: string, sources: Sources): ViewPlan {
  const { brief, subject, chosen, pictures, add } = sources;
  const about = pick(subject, brief.subjects, "subject");
  const { words, shape = about.shape, pictures: shown = [] } = pick(view, brief.views, "view");
  const filled = words.replaceAll(
    /\{([^{}]*)\}/g,
    (_all, name: string) =>
      find(name, [about.words, brief.words]) ??
      refuse(`The view ${view} needs the words {${name}}, and the brief has none for ${subject}.`),
  );
  const files = [pictures, find(subject, [chosen?.subjects]), about.pictures];
  return {
    view,
    shape,
    words: add ? `${filled}\n\n${add}` : filled,
    pictures: shown.map(({ name, mirrored = false }) => ({
      name,
      file:
        find(name, files) ??
        refuse(
          `The view ${view} needs the picture ${name} of ${subject}. Name it in the brief, in the multi-view selection, or with --pictures.`,
        ),
      mirrored,
    })),
  };
}
