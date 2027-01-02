// @generated from tools/screen-feedback/schemas/feedback-log.schema.json by npm run generate

export type LogEvent =
  Sent | Acknowledged | Replied | CalloutsReplaced | Requested | RequestWithdrawn;
export type Context = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: "https://melodicsoftware.com/ns/screen-feedback#";
    "sf:snapshot": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#snapshot";
      "@type": "@json";
    };
    "sf:unmarked": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#unmarked";
      "@type": "@id";
    };
    "sf:marked": { "@id": "https://melodicsoftware.com/ns/screen-feedback#marked"; "@type": "@id" };
    "sf:target": { "@id": "https://melodicsoftware.com/ns/screen-feedback#target"; "@type": "@id" };
  },
];
type Iri = string;
/**
 * UTC with milliseconds, always in this form, so that the order of the letters is the order in time.
 */
type Time = string;
/**
 * What stands around the source: the frames that show it, the nearest first, or the URL of the page with the callout.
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
 * Something private, or a frame, could not be hidden for sure, or taking the screenshot failed, or the page went before it was stored, or did not answer in time for the named step.
 */
type WhyNoScreenshot =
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
type Breadcrumb = Opened | Used | Dragged | Chose | Pressed;
/**
 * What the mark is around or on, apart from the element in the selector. An element with the shape as drawn on it is one of several things that the mark is around. An element without a shape is the part of the element that was clicked. A FragmentSelector for https://melodicsoftware.com/ns/screen-feedback#object is an object that the application draws there. Its refinedBy tells where it was in the shape that is drawn, and the shape moves along with it. A string is the id of a callout. A callout is here when more than half of it lies in the mark, when more than half of the mark lies on it, or when the comment replies to it.
 *
 * @minItems 1
 */
type Covers = [Iri | { selector: Selectors }, ...(Iri | { selector: Selectors })[]];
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
    sf: "https://melodicsoftware.com/ns/screen-feedback#";
    "sf:request": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#request";
      "@type": "@json";
    };
    "sf:response": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#response";
      "@type": "@json";
    };
  },
];
/**
 * Ids of the comments that were made for the question.
 *
 * @minItems 1
 */
type CommentsForQuestion = [string, ...string[]];
/**
 * What an agent calls itself when several work on one page. Left out, it is the one without a name.
 */
type AgentName = string;
export type AgentReply = Progress | Objection;
/**
 * Only explains or asks, so it has no evidence that would make it look like a checked claim. Its links are for whoever wants to read more.
 *
 * @minItems 1
 */
type Note = [Explanation | Reference, ...(Explanation | Reference)[]];
/**
 * The person presses it. A URL of another kind, in a log from elsewhere, could run a script.
 */
type LinkedPage = string;
/**
 * Has one judgment, and the evidence for it.
 *
 * @minItems 1
 */
type Finding = [
  Explanation | FindingText | Evidence | Link,
  ...(Explanation | FindingText | Evidence | Link)[],
];
type Step = ({ [k: string]: unknown } | { [k: string]: unknown } | { [k: string]: unknown }) & {
  id: string;
  title?: string;
  /**
   * What to do or to know.
   */
  text?: string;
  /**
   * URL on the same site that this step is about. Left out: the page that is open.
   */
  page?: string;
  target?: Target1;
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
  questions?: [
    SingleSelect | MultiSelect | Number | Text | Mark,
    ...(SingleSelect | MultiSelect | Number | Text | Mark)[],
  ];
} & ({ [k: string]: unknown } | { [k: string]: unknown } | { [k: string]: unknown }) & {
    id: string;
    title?: string;
    /**
     * What to do or to know.
     */
    text?: string;
    /**
     * URL on the same site that this step is about. Left out: the page that is open.
     */
    page?: string;
    target?: Target1;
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
    questions?: [
      SingleSelect | MultiSelect | Number | Text | Mark,
      ...(SingleSelect | MultiSelect | Number | Text | Mark)[],
    ];
  };
/**
 * The thing on the page that the step is about, named as for a callout: by a selector, by words that stand there once, or by both.
 */
type Target1 = ({ [k: string]: unknown } | { [k: string]: unknown }) & {
  selector?: string;
  quote?: string;
  /**
   * Selector of the frame that it is in.
   */
  frame?: string;
};

/**
 * What a person said about a page and what an agent replied. Events are only added, never changed. Each annotation in it is a W3C Web Annotation that can stand alone.
 */
export interface FeedbackLog {
  format: "feedback-log";
  version: 1;
  events: LogEvent[];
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
  "sf:missingFiles"?: [string, ...string[]];
  /**
   * @minItems 1
   */
  target: [Target, ...Target[]];
  body: (CommentText | Choice | ValueChanges | SuggestedEdit | Attachment | Origin)[];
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
   * URL of the document, https://melodicsoftware.com/ns/screen-feedback#tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
  /**
   * The first target of a snapshot holds it, the others name it.
   */
  state?: Snapshot | Iri;
  "sf:covers"?: Covers;
}
/**
 * The element that shows a document in another one. Two frames can show the same URL, or none.
 */
interface Frame {
  type: "SpecificResource";
  /**
   * URL of the document that the frame is in.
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
   * What the value is: http://www.w3.org/TR/media-frags/ for a time in a video, https://melodicsoftware.com/ns/screen-feedback#role for a role with a name, https://melodicsoftware.com/ns/screen-feedback#object for the name that the application gives to an object that it draws, in sf:covers.
   */
  conformsTo: string;
  value: string;
  refinedBy?: SvgSelector;
  "sf:isAmbiguous"?: IsAmbiguous;
  "sf:isUniqueWithoutNumbers"?: IsUniqueWithoutNumbers;
  /**
   * For an object that the application draws: what the application itself stores to find the place again, as JSON text, such as the point in the coordinates of a model.
   */
  "sf:anchor"?: string;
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
   * The screenshot without marks.
   */
  "sf:unmarked"?: string;
  /**
   * The screenshot with the marks.
   */
  "sf:marked"?: string;
  "sf:noScreenshot"?: WhyNoScreenshot;
  "sf:snapshot": Circumstances;
}
/**
 * How the application was when the person marked something.
 */
interface Circumstances {
  url: string;
  /**
   * Which version of the application it was, as the page itself says.
   */
  version?: string;
  viewport: { width: number; height: number; pixelRatio: number };
  /**
   * The title of the page.
   */
  title?: string;
  /**
   * How far the page was scrolled, in pixels.
   */
  scroll?: { x: number; y: number };
  /**
   * The document of the mark, when it is a frame.
   */
  frame?: { url: string; width: number; height: number };
  /**
   * The last ones in this tab, the oldest first. A reload and another page are one more open. A later mark of the same comment has only what is new. Empty: there were none. Left out: they were not recorded, or the person left them out.
   */
  breadcrumbs?: Breadcrumb[];
  /**
   * What the page reported, as for breadcrumbs.
   */
  pageErrors?: PageError[];
  /**
   * What the page asked for and did not get, as for breadcrumbs.
   */
  failedRequests?: FailedRequest[];
  browser?: Browser;
  pageState?: PageState;
}
interface Opened {
  at: Time;
  action: "open";
  url: string;
}
interface Used {
  at: Time;
  action: "click" | "type";
  on: Located;
}
interface Located {
  type: "SpecificResource";
  /**
   * URL of the document, https://melodicsoftware.com/ns/screen-feedback#tool, or the id of a callout, which is then quoted.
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
   * Such as Enter or Ctrl+S. A letter alone is recorded as character, because it can be a part of typed text.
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
  url: string;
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
  /**
   * Whether the person asked the system for reduced motion.
   */
  reducedMotion?: boolean;
  /**
   * The graphics processor, as the browser names it. Left out: it names none.
   */
  graphics?: string;
}
/**
 * The state of the application, as the page itself handed it over.
 */
interface PageState {
  /**
   * One sentence in plain words.
   */
  description: string;
  /**
   * JSON text: what the page needs to stand there again.
   */
  now: string;
}
export interface CommentText {
  type: "TextualBody";
  purpose: "commenting";
  value: string;
  /**
   * The target on which the text stands. Left out, it is about the whole comment.
   */
  "sf:target"?: string;
}
interface Choice {
  type: "TextualBody";
  /**
   * Assessing is the result of a review.
   */
  purpose: "classifying" | "assessing";
  value: string;
}
interface ValueChanges {
  type: "TextualBody";
  purpose: "editing";
  format: "application/json";
  /**
   * JSON text: a list of value, label, from and to. Value, from and to are as in the format changes.
   */
  value: string;
}
/**
 * Other words for the ones that the target named by sf:target quotes.
 */
interface SuggestedEdit {
  type: "TextualBody";
  purpose: "editing";
  format: "text/plain";
  /**
   * Empty when nothing should stand there.
   */
  value: string;
  "sf:target": Iri;
}
interface Attachment {
  type: "Image" | "Text" | "Dataset" | "Video" | "Audio";
  id: Iri;
  /**
   * Media type, such as image/png.
   */
  format: string;
  label?: string;
}
/**
 * Where the arrow begins that points at the target named by sf:target.
 */
export interface Origin {
  type: "SpecificResource";
  purpose: "linking";
  /**
   * URL of the document, https://melodicsoftware.com/ns/screen-feedback#tool, or the id of a callout, which is then quoted.
   */
  source: string;
  scope?: Scope;
  selector?: Selectors;
  "sf:covers"?: Covers;
  "sf:target": Iri;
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
  "sf:missingFiles"?: [string, ...string[]];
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
  answers: (AnsweredQuestion | SkippedQuestion | TunedValues | SkippedValue)[];
}
/**
 * Has at least one of answer, text and comments.
 */
interface AnsweredQuestion {
  question: string;
  /**
   * Ids of options, a number, or what the person wrote.
   */
  answer?: string | number | [string, ...string[]];
  /**
   * What the person adds in own words.
   */
  text?: string;
  comments?: CommentsForQuestion;
}
interface SkippedQuestion {
  question: string;
  isSkipped: true;
  comments?: CommentsForQuestion;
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
 * The agent has read the batch.
 */
export interface Acknowledged {
  type: "acknowledged";
  batch: Iri;
  at: Time;
  agent?: AgentName;
}
export interface Replied {
  type: "replied";
  /**
   * The newest batch about this comment that the agent had read. What was sent later has no reply yet.
   */
  batch: string;
  reply: AgentReply;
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
   * @minItems 1
   */
  body: [Message, ...Message[]];
}
/**
 * Replaces all callouts that the page showed before.
 */
export interface CalloutsReplaced {
  type: "callouts-replaced";
  page: string;
  at: Time;
  callouts: Callout[];
}
/**
 * What the agent says about one target: a note, or a finding with its evidence.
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
  body: Note | Finding;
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
  source: LinkedPage;
  label: string;
}
/**
 * The judgment of the agent: something is wrong, right as it is, better otherwise, or should change.
 */
interface FindingText {
  type: "TextualBody";
  purpose: "assessing";
  /**
   * May have several lines.
   */
  value: string;
}
/**
 * Stays collapsed under its label, such as Measurement.
 */
interface Evidence {
  type: "TextualBody";
  purpose: "describing";
  id: Iri;
  label: string;
  /**
   * May have several lines.
   */
  value: string;
}
interface Link {
  type: "SpecificResource";
  purpose: "linking";
  source: LinkedPage;
  label: string;
  /**
   * The evidence that it belongs to.
   */
  "sf:target"?: string;
}
/**
 * The newest request of an agent about a page replaces its previous one. Those of other agents stay.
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
  creator: { type: "Software"; name?: AgentName };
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
   * URL of the page.
   */
  source: string;
}
/**
 * What an agent wants from a person beside a page: what to look at, what to do and what to answer. It is data only: every text is shown as text, and nothing in it runs. The person can always comment, answer in own words, skip and ask something first, so no field allows or forbids that.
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
   * The tools that the person sees first, in this order: point, rectangle, ellipse, arrow, pen. The first one starts when a question asks for a mark. The others stay one press away. Left out: all, in their usual order.
   *
   * @minItems 1
   */
  tools?: [string, ...string[]];
  /**
   * What a comment can be, each kind by its id with the label that the person reads.
   */
  commentKinds?: { [k: string]: string };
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
   * @maxItems 60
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
interface SingleSelect {
  id: string;
  question: string;
  description?: string;
  kind: "single-select";
  /**
   * @minItems 2
   * @maxItems 9
   */
  options: [Option, Option, ...Option[]];
  suggestion?: SuggestedOption;
}
interface Option {
  id: string;
  label: string;
  /**
   * What it means, in one line.
   */
  description?: string;
  sets?: Sets;
  /**
   * What has to come with this answer.
   */
  needs?: "text" | "mark";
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
interface MultiSelect {
  id: string;
  question: string;
  description?: string;
  kind: "multi-select";
  /**
   * @minItems 2
   * @maxItems 9
   */
  options: [Option, Option, ...Option[]];
  /**
   * Left out: any number. To choose none is to skip.
   */
  minItems?: number;
  /**
   * Left out: all.
   */
  maxItems?: number;
  suggestion?: SuggestedOptions;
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
  description?: string;
  kind: "number";
  min: number;
  max: number;
  /**
   * Counted from min.
   */
  step: number;
  unit?: string;
  suggestion?: SuggestedNumber;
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
interface Text {
  id: string;
  question: string;
  description?: string;
  kind: "text";
  suggestion?: SuggestedText;
}
/**
 * As for one option.
 */
interface SuggestedText {
  answer: string;
  why: string;
}
/**
 * The person marks something on the page. The answer is the comments made for it.
 */
interface Mark {
  id: string;
  question: string;
  description?: string;
  kind: "mark";
}
/**
 * The agent no longer needs an answer to a request. What was said to it stays.
 */
export interface RequestWithdrawn {
  type: "request-withdrawn";
  request: Iri;
  at: Time;
}
