// @generated from tools/visual-review/schemas/picture-captions.schema.json by npm run generate

/**
 * What a person reads about pictures before and after a change, and in which order they come.
 */
export interface PictureCaptions {
  $schema?: string;
  format: "picture-captions";
  version: 1;
  /**
   * What changes, such as: Door with a bell.
   */
  title: string;
  /**
   * The pictures, those to look at first at the top. Pictures without an entry follow if they changed.
   */
  changes: {
    /**
     * The name of the file without its ending, such as panel/open. Without dark-, light- or forced- at the front of its name, it stands for all colors.
     */
    picture: string;
    /**
     * What is seen. Left out, it is the name of the picture.
     */
    title?: string;
    /**
     * What is different, and why, in one or two sentences.
     */
    words?: string;
    /**
     * Where to look when the change is small, in pixels of the picture. The page opens there, and 0 shows the whole.
     */
    area?: { x: number; y: number; width: number; height: number };
  }[];
}
