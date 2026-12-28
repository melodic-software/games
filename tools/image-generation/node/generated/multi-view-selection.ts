// @generated from tools/image-generation/schemas/multi-view-selection.schema.json by npm run generate

/**
 * Which picture was chosen for each view of a subject. Keep one file for each maker whose pictures should go together.
 */
export interface MultiViewSelection {
  format: "multi-view-selection";
  version: 1;
  /**
   * The names of the subjects, and in each the files by the names of the views.
   */
  subjects: {
    [k: string]: {
      [k: string]: string;
    };
  };
}
