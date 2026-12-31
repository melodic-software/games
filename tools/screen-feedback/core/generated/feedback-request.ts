// @generated from tools/screen-feedback/schemas/feedback-request.schema.json by npm run generate

/**
 * The agent calls the request by it. c1, c2 and so on are the keys of comments.
 */
type RequestId = string;
/**
 * A value as in the format values, with only what a request needs, and with the place where it is written.
 */
type Value =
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
      css: Css;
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
      css: Css;
    }
  | { kind: "color"; label: string; start: string; css: Css };
/**
 * A custom property or an attribute of the root element. Nothing else on the page can be written.
 */
type Css = string;
export type Step = Step1 & {
  id: Id;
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
  tunes?:
    | [ValueId]
    | [ValueId, ValueId]
    | [ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
    | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
    | [
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
      ]
    | [
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
        ValueId,
      ];
  /**
   * @minItems 1
   * @maxItems 5
   */
  asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
} & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  } & Step1 & {
    id: Id;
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
    tunes?:
      | [ValueId]
      | [ValueId, ValueId]
      | [ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId, ValueId]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ]
      | [
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
          ValueId,
        ];
    /**
     * @minItems 1
     * @maxItems 5
     */
    asks?: [Ask] | [Ask, Ask] | [Ask, Ask, Ask] | [Ask, Ask, Ask, Ask] | [Ask, Ask, Ask, Ask, Ask];
  };
type Step1 = { [k: string]: unknown } | { [k: string]: unknown } | { [k: string]: unknown };
type Id = string;
/**
 * The thing on the page that the step is about, named as for a callout: by a selector, by words that stand there once, or by both.
 */
type At = At1 & {
  selector?: string;
  quote?: string;
  /**
   * Selector of the frame that it is in.
   */
  frame?: string;
};
type At1 = { [k: string]: unknown } | { [k: string]: unknown };
type Setting = number | boolean | string;
type ValueId = string;
export type Ask = One | Some | Number | Words | Mark;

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
  id: RequestId;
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
  values?: { [k: string]: Value };
  /**
   * Shown one after the other. With only one the person sees no steps.
   *
   * @minItems 1
   * @maxItems 20
   */
  steps:
    | [Step]
    | [Step, Step]
    | [Step, Step, Step]
    | [Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step, Step]
    | [
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
      ]
    | [
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
      ]
    | [
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
      ]
    | [
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
      ]
    | [
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
        Step,
      ];
}
/**
 * Settings that the page shows meanwhile, by the ids of the values.
 */
interface Sets {
  [k: string]: Setting;
}
/**
 * Settings that the page shows meanwhile, by the ids of the values.
 */
interface Sets1 {
  [k: string]: Setting;
}
/**
 * The person chooses one option.
 */
interface One {
  id: Id;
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
  id: Id;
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
  answer: Id;
  why: string;
}
/**
 * The person chooses any number of options.
 */
interface Some {
  id: Id;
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
  answer: [Id, ...Id[]];
  why: string;
}
/**
 * The person sets a number.
 */
interface Number {
  id: Id;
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
interface Words {
  id: Id;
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
  id: Id;
  question: string;
  about?: string;
  kind: "mark";
}
