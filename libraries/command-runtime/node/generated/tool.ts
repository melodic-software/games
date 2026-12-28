// @generated from libraries/command-runtime/schemas/tool.schema.json by npm run generate

/**
 * <name>.tool.json describes one tool. <name>.ts beside it exports run, which gets every argument in one object and returns the answer.
 */
export interface ToolCard {
  $schema?: string;
  /**
   * Version of this format. Left out, it is 1.
   */
  version?: 1;
  /**
   * One job, in one sentence.
   */
  summary: string;
  /**
   * JSON Schema of what goes in. A property with "reads": "<format>/<version>" takes a path: the file is checked, and run gets its content. A list of them takes a file in any of these formats, today's first. A property with "path": true takes the path of any file, or a place in a JSON file that holds one, such as pick.json#/picked/0/file. A property with "shellOnly": true, such as one that runs a command, is not offered over MCP.
   */
  input: {
    type: "object";
    properties: {
      [k: string]: unknown;
    };
    required?: string[];
    [k: string]: unknown;
  };
  /**
   * JSON Schema of each setting, by name. Each needs a default. The same name means the same thing in every tool. A setting with "adapters": "<folder>" takes the name of a file in that folder, and run gets that module. Or "<package>/<folder>", for what another package offers there in its exports.
   */
  settings?: {
    [k: string]: {
      [k: string]: unknown;
    };
  };
  /**
   * JSON Schema of an answer that means no, such as a failed check. The answer is still given, and a shell gets exit code 1.
   */
  saysNo?: {
    [k: string]: unknown;
  };
  /**
   * For a whole tool that is of no use without its events, or that no agent may start by itself. It is not offered over MCP.
   */
  shellOnly?: true;
  /**
   * Format and version of the answer, such as values/1.
   */
  writes: string;
}
