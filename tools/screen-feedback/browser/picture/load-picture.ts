import { Refused } from "../../core/refused.ts";
import { word } from "../strings.ts";
import type { PictureWanted, takePicture } from "./page-picture.ts";

type Camera = { readonly takePicture: typeof takePicture };
export type LoadCamera = () => Promise<Camera>;

export function cameraAt(url: string): LoadCamera {
  let tries = 0;
  return () => {
    const again = tries > 0 ? `?${tries}` : "";
    tries += 1;
    return import(`${url}${again}`);
  };
}

export function pictureFrom(
  load: LoadCamera,
  ofPage: Pick<PictureWanted, "wasPassword">,
): (wanted: Pick<PictureWanted, "root" | "withMarks">) => Promise<Blob> {
  let loading: Promise<Camera> | undefined;
  return async (wanted) => {
    loading ??= load();
    let camera: Camera;
    try {
      camera = await loading;
    } catch {
      loading = undefined;
      throw new Refused("no-picture", "failed");
    }
    const missingGraphics = word("picture.missingGraphics");
    const picture = await camera.takePicture({ ...wanted, ...ofPage, missingGraphics });
    if (typeof picture === "string") {
      throw new Refused("no-picture", picture);
    }
    return picture;
  };
}
