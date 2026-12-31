// @generated from tools/screen-feedback/schemas/feedback-log.schema.json by npm run generate

export type Fact = Sent | Acknowledged | Answered | Explained | Requested;
export type Context = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: "urn:screen-feedback:";
    "sf:snapshot": { "@id": "urn:screen-feedback:snapshot"; "@type": "@json" };
    "sf:position": { "@id": "urn:screen-feedback:position"; "@type": "@json" };
    "sf:unmarked": { "@id": "urn:screen-feedback:unmarked"; "@type": "@id" };
    "sf:marked": { "@id": "urn:screen-feedback:marked"; "@type": "@id" };
    "sf:at": { "@id": "urn:screen-feedback:at"; "@type": "@id" };
  },
];
type Iri = string;
/**
 * UTC with milliseconds, always in this form, so that the order of the letters is the order in time.
 */
type Time = string;
/**
 * What stands around the source: the frames that show it, the nearest first, or the address of the page with the callout.
 */
type Scope = [Frame, ...Frame[]] | string;
/**
 * Several ways to the same place, the most reliable first. Left out, the whole document is meant.
 *
 * @minItems 1
 */
type Selectors = [
  CssSelector | TextQuoteSelector | FragmentSelector | SvgSelector,
  ...(CssSelector | TextQuoteSelector | FragmentSelector | SvgSelector)[],
];
/**
 * Several things fitted when this was stored, so to fit alone later does not say which one was meant.
 */
type IsAmbiguous = true;
/**
 * A thing in a row: nothing else said the same when this was stored, whatever the numbers. So it is still the same thing when only its numbers differ, as for a score.
 */
type IsUniqueWithoutNumbers = true;
/**
 * Something private, or a frame, could not be hidden for sure, or taking the picture failed, or the page went before it was stored, or did not answer in time for the named step.
 */
type WhyNoPicture =
  | "private"
  | "failed"
  | "unfinished"
  | "late-waiting"
  | "late-finding"
  | "late-hiding"
  | "late-capturing"
  | "late-showing";
/**
 * What the person did on the page. Typed text has no field.
 */
type Action = Opened | Used | Dragged | Chose | Pressed;
type Setting = number | boolean | string;
/**
 * Id of the comment or the request that began the thread.
 *
 * @minItems 1
 * @maxItems 1
 */
type AboutComment = [Iri];
/**
 * For a request and its responses alone, so that the context of all other annotations stays as it was.
 */
export type ContextOfRequests = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: "urn:screen-feedback:";
    "sf:request": { "@id": "urn:screen-feedback:request"; "@type": "@json" };
    "sf:response": { "@id": "urn:screen-feedback:response"; "@type": "@json" };
  },
];
/**
 * Ids of the comments that were made for the question.
 *
 * @minItems 1
 */
type CommentsForAsk = [string, ...string[]];
export type Answer = Progress | Objection;
/**
 * Only explains or asks, so it has no evidence that would make it look like a checked claim. Its links are for whoever wants to read more.
 *
 * @minItems 1
 */
type Note = [Explanation | Reference, ...(Explanation | Reference)[]];
/**
 * Has one verdict, and the evidence for it.
 *
 * @minItems 1
 */
type Recommendation = [
  Explanation | Verdict | Evidence | Link,
  ...(Explanation | Verdict | Evidence | Link)[],
];
type Step = (
  { [k: string]: unknown } | { [k: string]: unknown } | { [k: string]: unknown }
) & {
  id: string;
  title?: string;
  /**
   * What to do or to know.
   */
  words?: string;
  /**
   * Address on the same site that this step is about. Left out: the page that is open.
   */
  page?: string;
  at?: At;
  sets?: Sets;
  before?: Sets1;
  /**
   * Values that the person can change here. What was changed is an answer too.
   *
   * @minItems 1
   * @maxItems 12
   */
  tunes?: [string, ...string[]];
  /**
   * @minItems 1
   * @maxItems 5
   */
  asks?:
    | [One | Some | Number | Words1 | Mark]
    | [One | Some | Number | Words1 | Mark, One | Some | Number | Words1 | Mark]
    | [
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
      ]
    | [
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
      ]
    | [
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
        One | Some | Number | Words1 | Mark,
      ];
} & ({ [k: string]: unknown } | { [k: string]: unknown } | { [k: string]: unknown }) & {
    id: string;
    title?: string;
    /**
     * What to do or to know.
     */
    words?: string;
    /**
     * Address on the same site that this step is about. Left out: the page that is open.
     */
    page?: string;
    at?: At;
    sets?: Sets;
    before?: Sets1;
    /**
     * Values that the person can change here. What was changed is an answer too.
     *
     * @minItems 1
     * @maxItems 12
     */
    tunes?: [string, ...string[]];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?:
      | [One | Some | Number | Words1 | Mark]
      | [One | Some | Number | Words1 | Mark, One | Some | Number | Words1 | Mark]
      | [
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
        ]
      | [
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
        ]
      | [
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
          One | Some | Number | Words1 | Mark,
        ];
  };
/**
 * The thing on the page that the step is about, named as for a callout: by a selector, by words that stand there once, or by both.
 */
type At = ({ [k: string]: unknown } | { [k: string]: unknown }) & {
  selector?: string;
  quote?: string;
  /**
   * Selector of the frame that it is in.
   */
  frame?: string;
};

/**
 * What a person said about a page and what an agent answered. Facts are only added, never changed. Each annotation in it is a W3C Web Annotation that can stand alone.
 */
export interface FeedbackLog {
  format: "feedback-log";
  version: 1;
  facts: Fact[];
}
interface Sent {
  type: "sent";
  batch: Batch;
}
/**
 * What was sent in one go.
 */
export interface Batch {
  "@context": Context;
  id: Iri;
  type: "AnnotationCollection";
  created: Time;
  total: number;
  "sf:version": 1;
  first: {
    type: "AnnotationPage";
    id: Iri;
    startIndex: 0;
    /**
     * @minItems 1
     */
    items: [Comment | Reply | Response, ...(Comment | Reply | Response)[]];
  };
}
/**
 * Begins a thread.
 */
export interface Comment {
  "@context": Context;
  id: Iri;
  type: "Annotation";
  motivation: "commenting";
  created: Time;
  /**
   * UTC with milliseconds, always in this form, so that the order of the letters is the order in time.
   */
  modified?: string;
  creator: { type: "Person" };
  /**
   * The person took it back.
   */
  "sf:status"?: "withdrawn";
  /**
   * Names of files that the person added and that could not be kept.
   *
   * @minItems 1
   */
  "sf:missing"?: [string, ...string[]];
  /**
   * @minItems 1
   */
  target: [Target, ...Target[]];
  body: (Words | Choice | Suggestion | Rewording | Attachment | Goal | Origin)[];
}
/**
 * One mark, or the whole document when it has no selector. That of a callout has none when nothing fitted what the agent named, or several things did.
 */
export interface Target {
  type: "SpecificResource";
  /**
   * Lets a body say which target it is about.
   */
  id: string;
  /**
   * Address of the document, urn:screen-feedback:tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
  /**
   * The first target of a snapshot holds it, the others name it.
   */
  state?: Snapshot | Iri;
  /**
   * What the mark is around when that is more than one thing: each with the shape as drawn on it. A string is a part of the element, or the id of a callout. A callout is here when more than half of it lies in the mark, when more than half of the mark lies on it, or when the comment answers it.
   *
   * @minItems 1
   */
  "sf:covers"?: [string | { selector: Selectors }, ...(string | { selector: Selectors })[]];
  /**
   * Where it is in the world of a game, which a picture does not show.
   *
   * @minItems 1
   */
  "sf:position"?: [number, ...number[]];
}
/**
 * The element that shows a document in another one. Two frames can show the same address, or none.
 */
interface Frame {
  type: "SpecificResource";
  /**
   * Address of the document that the frame is in.
   */
  source: string;
  selector: Selectors;
}
interface CssSelector {
  type: "CssSelector";
  value: string;
  refinedBy?: SvgSelector | FragmentSelector;
}
interface SvgSelector {
  type: "SvgSelector";
  value: string;
}
interface FragmentSelector {
  type: "FragmentSelector";
  /**
   * What the value is: http://www.w3.org/TR/media-frags/ for a time in a film, urn:screen-feedback:role for a role with a name, urn:screen-feedback:object for an object of the application.
   */
  conformsTo: string;
  value: string;
  refinedBy?: SvgSelector;
  "sf:name"?: string;
  "sf:isAmbiguous"?: IsAmbiguous;
  "sf:isUniqueWithoutNumbers"?: IsUniqueWithoutNumbers;
}
export interface TextQuoteSelector {
  type: "TextQuoteSelector";
  exact: string;
  /**
   * The thing has more words than are quoted here.
   */
  "sf:part"?: "beginning";
  prefix?: string;
  suffix?: string;
  "sf:isAmbiguous"?: IsAmbiguous;
  "sf:isUniqueWithoutNumbers"?: IsUniqueWithoutNumbers;
}
export interface Snapshot {
  type: "TimeState";
  id: Iri;
  sourceDate: Time;
  /**
   * The picture without marks.
   */
  "sf:unmarked"?: string;
  /**
   * The picture with the marks.
   */
  "sf:marked"?: string;
  "sf:noPicture"?: WhyNoPicture;
  "sf:snapshot": Circumstances;
}
/**
 * How the application was when the person marked something.
 */
interface Circumstances {
  address: string;
  /**
   * Which version of the application it was, as the page itself says.
   */
  version?: string;
  window: { width: number; height: number; pixelRatio: number };
  /**
   * The document of the mark, when it is a frame.
   */
  frame?: { address: string; width: number; height: number };
  /**
   * The last ones in this tab, the oldest first. A reload and another page are one more open. A later mark of the same comment has only what is new. Empty: there were none. Left out: they were not recorded, or the person left them out.
   */
  actions?: Action[];
  /**
   * What the page reported, as for actions.
   */
  pageErrors?: PageError[];
  /**
   * What the page asked for and did not get, as for actions.
   */
  failedRequests?: FailedRequest[];
  browser?: Browser;
  application?: {
    /**
     * What the names and units in it mean, and who acts when it is not the person.
     */
    about: string;
    /**
     * The state as the application handed it over.
     */
    now: { [k: string]: unknown };
    /**
     * How values changed just before, the oldest first.
     */
    changes?: ValueChange[];
  };
}
interface Opened {
  at: Time;
  action: "open";
  address: string;
}
interface Used {
  at: Time;
  action: "click" | "type";
  on: Located;
}
interface Located {
  type: "SpecificResource";
  /**
   * Address of the document, urn:screen-feedback:tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
}
interface Dragged {
  at: Time;
  action: "drag";
  on: Located;
  to: Located;
}
/**
 * In a list, a switch or a slider.
 */
interface Chose {
  at: Time;
  action: "choose";
  on: Located;
  /**
   * Left out where the page is masked.
   */
  option?: string;
}
interface Pressed {
  at: Time;
  action: "key";
  /**
   * Such as Enter or Ctrl+S. A letter alone is told as character, because it can be a part of typed text.
   */
  key: string;
}
interface PageError {
  at: Time;
  /**
   * Without what stood in quotes, and with what looks secret masked.
   */
  message: string;
}
interface FailedRequest {
  at: Time;
  method: string;
  /**
   * Without its query, and with random-looking parts of its path hidden.
   */
  address: string;
  /**
   * Left out when no answer came.
   */
  status?: number;
}
interface Browser {
  name: string;
  platform: string;
  language: string;
  colorScheme: "light" | "dark";
  /**
   * In percent.
   */
  zoom?: number;
}
interface ValueChange {
  /**
   * Id of the value.
   */
  value: string;
  from: Setting;
  to: Setting;
  at: Time;
}
export interface Words {
  type: "TextualBody";
  purpose: "commenting";
  value: string;
  /**
   * The target on which the words stand. Left out, they are about the whole comment.
   */
  "sf:at"?: string;
}
interface Choice {
  type: "TextualBody";
  /**
   * Assessing is the result of a review.
   */
  purpose: "classifying" | "assessing";
  value: string;
}
interface Suggestion {
  type: "TextualBody";
  purpose: "editing";
  format: "application/json";
  /**
   * JSON text: a list of value, from and to, as in the format changes.
   */
  value: string;
}
/**
 * Other words for the ones that the target named by sf:at quotes.
 */
interface Rewording {
  type: "TextualBody";
  purpose: "editing";
  format: "text/plain";
  /**
   * Empty when nothing should stand there.
   */
  value: string;
  "sf:at": Iri;
}
interface Attachment {
  type: "Image" | "Text" | "Dataset" | "Video" | "Audio";
  id: Iri;
  /**
   * Media type, such as image/png.
   */
  format: string;
  "sf:name"?: string;
}
/**
 * Where the target named by sf:at should move.
 */
export interface Goal {
  type: "SpecificResource";
  purpose: "editing";
  /**
   * Address of the document, urn:screen-feedback:tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
  "sf:at": Iri;
  /**
   * Where it is in the world of a game, which a picture does not show.
   *
   * @minItems 1
   */
  "sf:position"?: [number, ...number[]];
  /**
   * Such as along the ground.
   */
  "sf:way"?: string;
  "sf:distance"?: string;
}
/**
 * Where the arrow begins that points at the target named by sf:at.
 */
export interface Origin {
  type: "SpecificResource";
  purpose: "linking";
  /**
   * Address of the document, urn:screen-feedback:tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
  "sf:at": Iri;
}
export interface Reply {
  "@context": Context;
  id: Iri;
  type: "Annotation";
  motivation: "replying";
  created: Time;
  /**
   * UTC with milliseconds, always in this form, so that the order of the letters is the order in time.
   */
  modified?: string;
  creator: { type: "Person" };
  /**
   * The person took it back.
   */
  "sf:status"?: "withdrawn";
  /**
   * Names of files that the person added and that could not be kept.
   *
   * @minItems 1
   */
  "sf:missing"?: [string, ...string[]];
  /**
   * The step of the request that the person asks about before answering.
   */
  "sf:step"?: string;
  target: AboutComment;
  /**
   * @minItems 1
   */
  body: [Message | Attachment, ...(Message | Attachment)[]];
}
interface Message {
  type: "TextualBody";
  purpose: "replying";
  value: string;
}
/**
 * What the person answers to a request.
 */
export interface Response {
  "@context": ContextOfRequests;
  id: Iri;
  type: "Annotation";
  motivation: "replying";
  creator: { type: "Person" };
  created: Time;
  /**
   * UTC with milliseconds, always in this form, so that the order of the letters is the order in time.
   */
  modified?: string;
  /**
   * The person took it back, so it counts for nothing.
   */
  "sf:status"?: "withdrawn";
  /**
   * Id of the request.
   *
   * @minItems 1
   * @maxItems 1
   */
  target: [Iri];
  "sf:response": FeedbackResponse;
}
/**
 * What a person answers to a feedback request.
 */
interface FeedbackResponse {
  /**
   * The person is through with the request. The newest response says it for all.
   */
  isFinished: boolean;
  /**
   * Only what is new. For each question and each value the newest response wins.
   */
  answers: (AnsweredAsk | SkippedAsk | TunedValues | SkippedValue)[];
}
/**
 * Has at least one of answer, words and comments.
 */
interface AnsweredAsk {
  ask: string;
  /**
   * Ids of options, a number, or what the person wrote.
   */
  answer?: string | number | [string, ...string[]];
  /**
   * What the person adds in own words.
   */
  words?: string;
  comments?: CommentsForAsk;
}
interface SkippedAsk {
  ask: string;
  isSkipped: true;
  comments?: CommentsForAsk;
}
interface TunedValues {
  /**
   * @minItems 1
   */
  tuned: [TunedValue, ...TunedValue[]];
}
interface TunedValue {
  value: string;
  from: number | boolean | string;
  to: number | boolean | string;
}
interface SkippedValue {
  value: string;
  isSkipped: true;
}
/**
 * The agent has stored the batch on its side.
 */
export interface Acknowledged {
  type: "acknowledged";
  batch: Iri;
  at: Time;
}
export interface Answered {
  type: "answered";
  /**
   * The newest batch about this comment that the agent had read. What was sent later is not answered.
   */
  batch: string;
  answer: Answer;
}
interface Progress {
  "@context": Context;
  id: Iri;
  type: "Annotation";
  motivation: "replying";
  creator: { type: "Software" };
  created: Time;
  target: AboutComment;
  "sf:status": "in-progress" | "done";
  /**
   * What was decided, for a record.
   */
  "sf:decision"?: string;
  body: Message[];
}
interface Objection {
  "@context": Context;
  id: Iri;
  type: "Annotation";
  motivation: "replying";
  creator: { type: "Software" };
  created: Time;
  target: AboutComment;
  "sf:status": "question" | "declined";
  /**
   * What was decided, for a record.
   */
  "sf:decision"?: string;
  /**
   * @minItems 1
   */
  body: [Message, ...Message[]];
}
/**
 * Takes the place of all callouts that the page showed before.
 */
export interface Explained {
  type: "explained";
  page: string;
  at: Time;
  callouts: Callout[];
}
/**
 * What the agent says about one target: a note, or a recommendation, which has a verdict.
 */
export interface Callout {
  "@context": Context;
  id: Iri;
  type: "Annotation";
  motivation: "describing";
  creator: { type: "Software" };
  created: Time;
  /**
   * @minItems 1
   * @maxItems 1
   */
  target: [Target];
  body: Note | Recommendation;
}
interface Explanation {
  type: "TextualBody";
  purpose: "describing";
  /**
   * May have several lines.
   */
  value: string;
}
/**
 * A page that a note names. It belongs to no evidence.
 */
interface Reference {
  type: "SpecificResource";
  purpose: "linking";
  source: string;
  "sf:name": string;
}
/**
 * The judgment of the agent: something is wrong, right as it is, better otherwise, or should change.
 */
interface Verdict {
  type: "TextualBody";
  purpose: "assessing";
  /**
   * May have several lines.
   */
  value: string;
}
/**
 * Stays folded under its label, such as Measurement.
 */
interface Evidence {
  type: "TextualBody";
  purpose: "describing";
  id: Iri;
  "sf:name": string;
  /**
   * May have several lines.
   */
  value: string;
}
interface Link {
  type: "SpecificResource";
  purpose: "linking";
  /**
   * The person presses it. An address of another kind, in a log from elsewhere, could run a script.
   */
  source: string;
  "sf:name": string;
  /**
   * The evidence that it belongs to.
   */
  "sf:at"?: string;
}
/**
 * The newest request about a page takes the place of the one before.
 */
export interface Requested {
  type: "requested";
  request: Request;
}
/**
 * What the agent wants from the person beside a page. Begins a thread, as a comment does.
 */
export interface Request {
  "@context": ContextOfRequests;
  id: Iri;
  type: "Annotation";
  motivation: "questioning";
  creator: { type: "Software" };
  created: Time;
  /**
   * @minItems 1
   * @maxItems 1
   */
  target: [WholePage];
  "sf:request": FeedbackRequest;
}
interface WholePage {
  type: "SpecificResource";
  /**
   * Address of the page.
   */
  source: string;
}
/**
 * What an agent wants from a person beside a page: what to look at, what to do and what to answer. It is data only: every text is shown as text, and nothing in it runs. The person can always comment, answer in own words, skip and ask something first, so no field allows or forbids that. The names are provisional.
 */
export interface FeedbackRequest {
  /**
   * Where an editor finds these rules. It sets nothing.
   */
  $schema?: string;
  format: "feedback-request";
  version: 1;
  /**
   * The agent calls the request by it. c1, c2 and so on are the keys of comments.
   */
  id: string;
  title: string;
  /**
   * Why the person is asked, and what happens with the answers.
   */
  purpose?: string;
  /**
   * The tools that stand in front, the first one ready when a question asks for a mark. All others stay within reach. Left out: point and rectangle.
   *
   * @minItems 1
   */
  tools?: [
    "point" | "rectangle" | "ellipse" | "arrow" | "pen",
    ...("point" | "rectangle" | "ellipse" | "arrow" | "pen")[],
  ];
  /**
   * What a comment can be, each by its id with the words that the person reads.
   */
  types?: { [k: string]: string };
  /**
   * Together sends all answers at the end, at-once sends each step when it is answered. Left out: together.
   */
  send?: "together" | "at-once";
  /**
   * What can be changed on the page while it runs, each value by its id.
   */
  values?: {
    /**
     * A value as in the format values, with only what a request needs, and with the place where it is written.
     */
    [k: string]:
      | {
          kind: "number";
          label: string;
          start: number;
          min: number;
          max: number;
          /**
           * Counted from min.
           */
          step: number;
          /**
           * Empty when it has none.
           */
          unit: string;
          /**
           * A custom property or an attribute of the root element. Nothing else on the page can be written.
           */
          css: string;
        }
      | {
          kind: "choice";
          label: string;
          start: string;
          /**
           * @minItems 2
           * @maxItems 24
           */
          options: [string, string, ...string[]];
          /**
           * A custom property or an attribute of the root element. Nothing else on the page can be written.
           */
          css: string;
        }
      | {
          kind: "color";
          label: string;
          start: string;
          /**
           * A custom property or an attribute of the root element. Nothing else on the page can be written.
           */
          css: string;
        };
  };
  /**
   * Shown one after the other. With only one the person sees no steps.
   *
   * @minItems 1
   * @maxItems 20
   */
  steps: [Step, ...Step[]];
}
/**
 * Settings that the page shows meanwhile, by the ids of the values.
 */
interface Sets {
  [k: string]: number | boolean | string;
}
/**
 * Settings that the page shows meanwhile, by the ids of the values.
 */
interface Sets1 {
  [k: string]: number | boolean | string;
}
/**
 * The person chooses one option.
 */
interface One {
  id: string;
  question: string;
  about?: string;
  kind: "one";
  /**
   * @minItems 2
   * @maxItems 9
   */
  of:
    | [Option, Option]
    | [Option, Option, Option]
    | [Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option, Option];
  suggest?: SuggestedOption;
}
interface Option {
  id: string;
  words: string;
  /**
   * What it means, in one line.
   */
  line?: string;
  /**
   * Path from the folder of the file.
   */
  picture?: string;
  sets?: Sets;
  /**
   * What has to come with this answer.
   */
  needs?: "words" | "mark";
}
/**
 * What the agent would answer, and why. It is shown as a suggestion and never chosen beforehand.
 */
interface SuggestedOption {
  answer: string;
  why: string;
}
/**
 * The person chooses any number of options.
 */
interface Some {
  id: string;
  question: string;
  about?: string;
  kind: "some";
  /**
   * @minItems 2
   * @maxItems 9
   */
  of:
    | [Option, Option]
    | [Option, Option, Option]
    | [Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option, Option];
  /**
   * Left out: any number. To choose none is to skip.
   */
  least?: number;
  /**
   * Left out: all.
   */
  most?: number;
  suggest?: SuggestedOptions;
}
/**
 * As for one option.
 */
interface SuggestedOptions {
  /**
   * @minItems 1
   */
  answer: [string, ...string[]];
  why: string;
}
/**
 * The person sets a number.
 */
interface Number {
  id: string;
  question: string;
  about?: string;
  kind: "number";
  min: number;
  max: number;
  /**
   * Counted from min.
   */
  step: number;
  unit?: string;
  suggest?: SuggestedNumber;
}
/**
 * As for one option.
 */
interface SuggestedNumber {
  answer: number;
  why: string;
}
/**
 * The person writes.
 */
interface Words1 {
  id: string;
  question: string;
  about?: string;
  kind: "words";
  suggest?: SuggestedWords;
}
/**
 * As for one option.
 */
interface SuggestedWords {
  answer: string;
  why: string;
}
/**
 * The person marks something on the page. The answer is the comments made for it.
 */
interface Mark {
  id: string;
  question: string;
  about?: string;
  kind: "mark";
}
