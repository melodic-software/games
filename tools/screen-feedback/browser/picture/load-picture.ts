import { Refused } from "../../core/refused.ts";
import type { PictureWanted, takePicture } from "./page-picture.ts";

type Camera = { readonly takePicture: typeof takePicture };

/** Loads what draws a page only when somebody wants a picture, because it is large. */
export function pictureFrom(address: string): (wanted: PictureWanted) => Promise<Blob> {
  let tries = 0;
  let loading: Promise<Camera> | undefined;

  function load(): Promise<Camera> {
    // Why: browsers of 2024 remember that an address did not load.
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
      throw new Refused("no-picture", "");
    }
    return camera.takePicture(wanted);
  };
}
