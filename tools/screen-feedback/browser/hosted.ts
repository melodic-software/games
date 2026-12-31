import { attachFrom } from "./deliveries/attach.ts";
import { intake } from "./deliveries/intake.ts";
import { cameraAt } from "./picture/load-picture.ts";
import type { Opening } from "./second-tap.ts";
import { partedIn } from "./storage/on-the-way.ts";
import { placeOf } from "./storage/what-waits.ts";
import type { WasPassword } from "./surface/private.ts";
import type { Tag } from "./tag.ts";
import { openWithDelivery } from "./with-delivery.ts";

interface Wish {
  readonly isPointing: boolean;
  readonly isAsked: boolean;
  readonly opening?: Opening;
  readonly shown: () => void;
  readonly address: string;
  readonly wasPassword: WasPassword;
}
declare const PICTURE: string;

export function openHosted({ intake: goal, ...tag }: Tag, { address, ...wish }: Wish): void {
  const { repository, target } = goal;
  const nameOfStorage = placeOf(goal);
  openWithDelivery(
    {
      ...tag,
      goal: target === undefined ? repository : `${repository} #${target}`,
      delivery: (readFile) =>
        intake(goal, { attach: attachFrom(readFile), parted: partedIn(nameOfStorage) }),
    },
    { ...wish, nameOfStorage, loadCamera: cameraAt(new URL(PICTURE, address).href) },
  );
}
