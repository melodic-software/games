// @generated from capabilities/picture-making/contract/picture-brief.schema.json by npm run generate

/**
 * What every maker is asked for, in the same words.
 */
export interface PictureBrief {
  format: "picture-brief";
  version: 1;
  /**
   * What the picture shows, in small letters, digits and hyphens.
   */
  name: string;
  /**
   * Kind of picture, such as character, place or material. Rankings are counted by it, so use the same word every time.
   */
  kind: string;
  /**
   * Width to height, such as 3:2.
   */
  shape: string;
  words: string;
}
