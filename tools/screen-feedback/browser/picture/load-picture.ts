import { Refused } from "../../core/refused.ts";
import type { PictureWanted, takePicture } from "./page-picture.ts";

type OfPage = "wasPassword" | "ofPlace";
type Camera = { readonly takePicture: typeof takePicture };

export function pictureFrom(
  address: string,
  ofPage: Pick<PictureWanted, OfPage>,
): (wanted: Omit<PictureWanted, OfPage>) => Promise<Blob> {
  let tries = 0;
  let loading: Promise<Camera> | undefined;

  function load(): Promise<Camera> {
    const again = tries > 0 ? `?${tries}` : "";
    tries += 1;
    return import(`${address}${again}`);
  }
  return async (wanted) => {
    loading ??= load();
    let camera: Camera;
    try {
      camera = await loading;
    } catch {
      loading = undefined;
      throw new Refused("no-picture", "failed");
    }
    const picture = await camera.takePicture({ ...wanted, ...ofPage });
    if (typeof picture === "string") {
      throw new Refused("no-picture", picture);
    }
    return picture;
  };
}
