import type { Page } from "playwright-core";

/** An invented world of 500 places that a person flies through by wheel and drag. */
export const startWorld = (page: Page, isMoving = false): Promise<void> =>
  page.evaluate((moves) => {
    const places = Array.from({ length: 500 }, (_, index) => ({
      id: `place-${index}`,
      name: `Place ${index}`,
      x: ((index * 7919) % 10_000) / 10,
      y: ((index * 104_729) % 10_000) / 10,
    }));
    const camera = { x: 500, y: 500, width: 1000 };
    const canvas = document.createElement("canvas");
    canvas.id = "world";
    canvas.style.cssText = "position: fixed; inset: 0";
    Object.assign(canvas, { width: innerWidth, height: innerHeight });
    document.body.replaceChildren(canvas);
    const label = document.createElement("div");
    label.id = "label";
    label.style.cssText =
      "position: fixed; left: 0; top: 0; font: 16px sans-serif; color: white; background: #333";
    document.body.append(label);
    const scale = () => innerWidth / camera.width;
    const toScreen = (at: { x: number; y: number }) => ({
      x: innerWidth / 2 + (at.x - camera.x) * scale(),
      y: innerHeight / 2 + (at.y - camera.y) * scale(),
    });
    const toWorld = (at: { x: number; y: number }) => ({
      x: camera.x + (at.x - innerWidth / 2) / scale(),
      y: camera.y + (at.y - innerHeight / 2) / scale(),
    });
    const boxOf = (at: { x: number; y: number; width?: number; height?: number }) => ({
      ...toScreen(at),
      width: (at.width ?? 0) * scale(),
      height: (at.height ?? 0) * scale(),
    });
    const listeners = new Set<() => void>();
    const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
    function paint(): void {
      pen.fillStyle = "#123";
      pen.fillRect(0, 0, innerWidth, innerHeight);
      pen.fillStyle = "#fc6";
      for (const place of places) {
        const { x, y } = toScreen(place);
        pen.fillRect(x - 3, y - 3, 6, 6);
      }
      const { x, y } = toScreen(places[1] as (typeof places)[number]);
      label.textContent = "Place 1";
      label.style.transform = `translate(${x}px,${y + 8}px)`;
      for (const listener of listeners) {
        listener();
      }
    }
    const heard: string[] = [];
    for (const type of ["keydown", "wheel", "pointerdown", "pointermove", "pointerup"]) {
      addEventListener(type, (event) => {
        heard.push(type === "keydown" ? `key ${(event as KeyboardEvent).key}` : type);
      });
    }
    const fly = (next: Partial<typeof camera>) => {
      Object.assign(camera, next);
      paint();
    };
    Object.assign(globalThis, {
      world: { camera, fly, toScreen, toWorld, boxOf, places, heard },
      place: (index: number) => ({
        name: `Place ${index}`,
        place: { id: `place-${index}`, x: places[index]?.x, y: places[index]?.y },
      }),
      screenFeedback: {
        onReady: (feedback: unknown) => {
          Object.assign((globalThis as unknown as { world: object }).world, { feedback });
        },
        objects: {
          hitTest(point: { x: number; y: number }) {
            const at = toWorld(point);
            const [near] = places
              .map((one) => ({ one, far: Math.hypot(one.x - at.x, one.y - at.y) * scale() }))
              .toSorted((one, other) => one.far - other.far);
            const isOn = near !== undefined && near.far < 20;
            return {
              name: isOn ? near.one.name : `Empty space near ${near?.one.name}`,
              place: { id: near?.one.id, ...at },
              box: { ...point, width: 0, height: 0 },
            };
          },
          getByName: (name: string, place?: { x: number; y: number }) =>
            place && { name, box: boxOf(place), isHidden: false },
          show: (_: string, place?: { x: number; y: number }) =>
            place && fly({ x: place.x, y: place.y, width: 200 }),
        },
        state: {
          read: () => ({
            description:
              "Camera at " +
              Math.round(camera.x) +
              ", " +
              Math.round(camera.y) +
              ", " +
              Math.round(camera.width) +
              ' wide, search "river"',
            now: { ...camera, search: "river" },
          }),
          restore: (now: typeof camera) => fly({ x: now.x, y: now.y, width: now.width }),
        },
        subscribe(changed: () => void) {
          listeners.add(changed);
          return () => listeners.delete(changed);
        },
      },
    });
    paint();
    if (moves) {
      const turn = (now: number): void => {
        fly({ x: 500 + 100 * Math.sin(now / 700), y: 500 + 100 * Math.cos(now / 900) });
        requestAnimationFrame(turn);
      };
      requestAnimationFrame(turn);
    }
  }, isMoving);
