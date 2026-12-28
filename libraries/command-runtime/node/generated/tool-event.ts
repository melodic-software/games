// @generated from libraries/command-runtime/schemas/tool-event.schema.json by npm run generate

/**
 * Something that happened, told to a program that waits. Every tool says it in this one format, so whoever waits has to read only this.
 */
export interface ToolEvent {
  format: "tool-event";
  version: 1;
  /**
   * No other event has it.
   */
  id: string;
  /**
   * What happened: first what it is about, then the verb, such as comment.left.
   */
  name: string;
  /**
   * Milliseconds since 1970.
   */
  at: number;
  /**
   * The tool that says it.
   */
  from: string;
  /**
   * Whom it is for. Left out, it is for everybody who waits.
   */
  to?: string;
  /**
   * The id of the event that this one answers.
   */
  answers?: string;
  /**
   * All of it in one line, for a person or an agent.
   */
  text: string;
  /**
   * What belongs to this name. The part that says it describes it. It says where to look, and does not repeat a whole file.
   */
  data?: {
    [k: string]: unknown;
  };
}
