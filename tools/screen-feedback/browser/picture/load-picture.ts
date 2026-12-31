import { Refused } from "../../core/refused.ts";
import type { WasPassword } from "../surface/shown-passwords.ts";
import type { PictureWanted, takePicture } from "./page-picture.ts";

type Camera = { readonly takePicture: typeof takePicture };

export function pictureFrom(
  address: string,
  wasPassword: WasPassword,
): (wanted: Omit<PictureWanted, "wasPassword">) => Promise<Blob> {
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
    const picture = await camera.takePicture({ ...wanted, wasPassword });
    if (typeof picture === "string") {
      throw new Refused("no-picture", picture);
    }
    return picture;
  };
}
