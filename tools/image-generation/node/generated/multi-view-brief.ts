// @generated from tools/image-generation/schemas/multi-view-brief.schema.json by npm run generate

/**
 * Named views, and the subjects that can be shown in them. All names are small letters, digits and hyphens.
 */
export interface MultiViewBrief {
  format: "multi-view-brief";
  version: 1;
  words?: Words;
  views: {
    [k: string]: View;
  };
  subjects: {
    [k: string]: Subject;
  };
}
/**
 * Words that every view may use.
 */
interface Words {
  [k: string]: string;
}
interface View {
  /**
   * What the maker is told. {name} stands for the words with that name, of the subject first and then of all.
   */
  words: string;
  /**
   * Width to height, such as 3:2. Left out, it is that of the subject.
   */
  shape?: string;
  /**
   * Pictures that go along, in the order that the words count them.
   */
  pictures?: Shown[];
}
interface Shown {
  /**
   * Name of a picture of the subject, or of a view in the multi-view selection.
   */
  name: string;
  /**
   * Whether left and right change places first.
   */
  mirrored?: boolean;
}
interface Subject {
  /**
   * Width to height, such as 3:2.
   */
  shape: string;
  words?: Words1;
  /**
   * Files by name.
   */
  pictures?: {
    [k: string]: string;
  };
}
/**
 * What is said only of this subject.
 */
interface Words1 {
  [k: string]: string;
}
