import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";
import {
  type Answers,
  type LocalServer,
  preloadPages,
  serveLocally,
  typeOfFile,
} from "@melodic-software/local-web-server";

import type { Review } from "../core/review.ts";
import { type Caption, planReview } from "./plan-review.ts";

interface Given {
  readonly before?: string | undefined;
  readonly after: string;
  readonly title: string;
  readonly captions: readonly Caption[];
  readonly port: number;
  readonly feedback: Answers;
}

const endings = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg"];
const core = fileURLToPath(new URL(".", import.meta.resolve("../core/review.ts")));

const sides = ["before", "after"] as const;
type Side = (typeof sides)[number];

function picturesIn(folder: string, side: Side): ReadonlyMap<string, string> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && endings.includes(extname(one.name).toLowerCase()))
    .map(({ parentPath, name }) => join(parentPath, name));
  if (files.length === 0) {
    throw wrongRequest(`There are no pictures in ${folder}.`);
  }
  return new Map(
    files.flatMap((file) => {
      const name = relative(folder, file).replaceAll(sep, "/");
      const [, said] = /-(before|after)\.\w+$/.exec(name) ?? [];
      return said && said !== side ? [] : [[name.replace(/-(?:before|after)(\.\w+)$/, "$1"), file]];
    }),
  );
}
const addressOf = (side: string, name: string): string =>
  [side, ...name.split("/")].map(encodeURIComponent).join("/");

/**
 * Serves the page that shows each picture before and after, side by side. All that it needs is read
 * before it opens, so nothing that changes on the disk afterwards changes or breaks it.
 */
export async function serveReview({
  title,
  captions,
  port,
  feedback,
  ...folders
}: Given): Promise<{
  readonly server: LocalServer;
  readonly review: Review;
  readonly seen: string;
}> {
  const files = {
    before: folders.before ? picturesIn(folders.before, "before") : new Map<string, string>(),
    after: picturesIn(folders.after, "after"),
  };
  const shown = new Map(
    sides.flatMap((side) =>
      [...files[side]].map(([name, file]) => [`${side}/${name}`, readFileSync(file)] as const),
    ),
  );
  const bytesOf = (side: Side, name: string) => shown.get(`${side}/${name}`) ?? Buffer.of();
  const review: Review = {
    title,
    isCompared: folders.before !== undefined,
    changes: planReview({
      before: [...files.before.keys()],
      after: [...files.after.keys()],
      captions,
      isSame: (name) => bytesOf("before", name).equals(bytesOf("after", name)),
      addressOf: (side, name) => `pictures/${addressOf(side, name)}`,
    }),
  };
  const server = await serveLocally({
    port,
    answers: {
      ...feedback,
      "GET /": await preloadPages({
        folder: join(import.meta.dirname, "../browser"),
        start: "index.html",
        folders: { core },
        packages: {
          "@melodic-software/image-comparison": import.meta.resolve(
            "@melodic-software/image-comparison",
          ),
          "@melodic-software/design-system": import.meta.resolve("@melodic-software/design-system"),
          "@melodic-software/localization": import.meta.resolve("@melodic-software/localization"),
        },
      }),
      "GET /review": () => review,
      "GET /pictures/": ({ rest }) => {
        const picture = shown.get(rest as `${Side}/${string}`);
        return picture && new Response(picture, { headers: { "content-type": typeOfFile(rest) } });
      },
    },
  });
  const seen = createHash("sha256");
  for (const picture of shown.values()) {
    seen.update(picture);
  }
  return { server, review, seen: seen.digest("hex") };
}
