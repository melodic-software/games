// @generated from capabilities/picture-making/contract/picture-round.schema.json by npm run generate

/**
 * One brief, and what the makers made of it. Saved as round.json beside its pictures.
 */
export interface PictureRound {
  format: "picture-round";
  version: 2;
  /**
   * Name of the brief with a number. Also the name of its folder.
   */
  name: string;
  brief: PictureBrief;
  /**
   * When the picks of another round were joined into one picture: that round, and the words that asked for it in place of those of the brief.
   */
  combines?: {
    round: string;
    words: string;
  };
  /**
   * Pictures that every maker was given to look at, in this order.
   */
  references?: string[];
  pictures: Picture[];
  /**
   * Makers that gave less than they were asked for, each reason once.
   */
  missing: {
    maker: string;
    why: string;
    outOfUsage: boolean;
  }[];
}
/**
 * What every maker is asked for, in the same words.
 */
interface PictureBrief {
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
interface Picture {
  maker: string;
  file: string;
  /**
   * What the picture was made from, when that can be edited.
   */
  source?: string;
  width: number;
  height: number;
  /**
   * Program, version and kind of account.
   */
  origin: string;
  /**
   * What the terms of the maker say about using it.
   */
  terms: string;
  /**
   * How long it took.
   */
  seconds: number;
}
