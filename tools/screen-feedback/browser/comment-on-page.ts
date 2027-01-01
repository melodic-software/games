import { newComment, newIdAlsoOnPlainHttp } from "../core/annotation.ts";
import { urlHere } from "./surface/describe.ts";

export const commentOnPage = () =>
  newComment({ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source: urlHere() });
