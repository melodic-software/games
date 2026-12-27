// @generated from capabilities/picture-making/contract/picture-round-1.schema.json by npm run generate

/**
 * Makers that gave less than they were asked for, each reason once.
 */
type Missing = {
  maker: string;
  why: string;
  outOfUsage: boolean;
}[];

/**
 * How rounds were kept at first. They open as before, and nobody writes them any more.
 */
export interface PictureRoundOne {
  format: "picture-round";
  version: 1;
  /**
   * Name of the brief with a number. Also the name of its folder.
   */
  name: string;
  brief: PictureBrief;
  /**
   * The exact words every maker was given.
   */
  sent: string;
  /**
   * Name of the round whose picks were combined.
   */
  combines?: string;
  /**
   * What the picture shows, apart from how it looks. Only when the brief kept the two apart.
   */
  scene?: {
    kind: string;
    words: string;
  };
  /**
   * Pictures every maker was given to look at, in the order the words count them.
   */
  references?: {
    file: string;
    sha256: string;
  }[];
  pictures: Picture[];
  missing: Missing;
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
  sha256: string;
  width: number;
  height: number;
  /**
   * Program, version and kind of account.
   */
  origin: string;
  /**
   * What the maker's terms say about using it. Older rounds spell it in the British way.
   */
  licenseNotes?: string;
  /**
   * How long it took.
   */
  seconds: number;
  /**
   * This interface was referenced by `Picture`'s JSON-Schema definition
   * via the `patternProperty` "^licen[^s]eNotes$".
   */
  [k: string]: string | number | undefined;
}
