// @generated from libraries/tuning-values/schemas/scene-objects.schema.json by npm run generate

/**
 * What a person can point at, and the values that shape each thing.
 */
export interface SceneObjects {
  format: "scene-objects";
  version: 1;
  /**
   * What they belong to: a game, a character.
   */
  subject: string;
  /**
   * Each thing by its id. An id is never given to another thing in the same run.
   */
  things: {
    [k: string]: {
      name: string;
      /**
       * In the subject's own units and axes, with as many numbers as its space has. Left out for what has none, such as the sky or a sound.
       *
       * @minItems 1
       */
      place?: [number, ...number[]];
      /**
       * Ids of the values that shape it, the strongest first.
       *
       * Items: Never digits only. JavaScript moves such names to the front, and the order would be lost.
       */
      values: string[];
      /**
       * Anything else worth showing.
       */
      facts?: {
        [k: string]: number | boolean | string;
      };
    };
  };
}
