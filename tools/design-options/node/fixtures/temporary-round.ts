import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";

import { searchForWorkspaceRoot } from "vite";

import { type AnsweredOption, optionIn } from "../../core/answer.ts";
import type { DesignAnswer } from "../../core/generated/design-answer.ts";
import type { DesignRound } from "../../core/generated/design-round.ts";
import type { DesignRoundEvent } from "../../core/generated/design-round-event.ts";
import type { ToolEvent } from "../../core/generated/tool-event.ts";
import { type Color, paintPicture } from "./paint-image.ts";
import { smallRound } from "./small-round.ts";
import { pathWithMagick } from "./stand-in-magick.ts";
import { toneOf } from "./tone.ts";

const repository = searchForWorkspaceRoot(import.meta.dirname);
const toolbox = fileURLToPath(import.meta.resolve("@melodic-software/command-runner/toolbox.ts"));
const patienceMilliseconds = 15_000;

const colors: Readonly<Record<string, Color>> = {
  today: [40, 90, 200],
  ripples: [120, 200, 220],
  glints: [180, 180, 190],
  orange: [230, 120, 40],
  spotted: [220, 200, 60],
  thundercloud: [60, 60, 90],
  gingerbread: [150, 90, 40],
  lighthouse: [250, 250, 240],
  buttercup: [250, 220, 30],
};

const pictureSize = { width: 64, height: 36 };
const tones = { marimba: 220, didgeridoo: 110 };

export type HeardEvent = ToolEvent & { readonly data: DesignRoundEvent };

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

async function until(isTrue: () => boolean, what: () => string): Promise<void> {
  const end = Date.now() + patienceMilliseconds;
  while (!isTrue()) {
    if (Date.now() > end) {
      throw new Error(`It did not happen: ${what()}`);
    }
    await new Promise((done) => setTimeout(done, 25));
  }
}

export type PracticeRound = ReturnType<typeof openPracticeRound>;

/** A folder with a round, and the real command that opens it. Gone afterwards. */
export function openPracticeRound(round: DesignRound = smallRound()) {
  const folder = mkdtempSync(join(tmpdir(), "design-rounds-"));
  const roundFile = join(folder, "round.json");
  const answerFile = join(folder, "answers", `${round.id}.json`);
  mkdirSync(join(folder, "pictures"));
  for (const [name, color] of Object.entries(colors)) {
    const file = join(folder, "pictures", `${name}.png`);
    writeFileSync(
      file,
      paintPicture(pictureSize, () => color),
    );
  }
  for (const [name, hertz] of Object.entries(tones)) {
    writeFileSync(join(folder, "pictures", `${name}.wav`), toneOf({ hertz, seconds: 4 }));
  }
  writeFileSync(roundFile, JSON.stringify(round));

  let program: ChildProcess | undefined;
  let said = "";
  let trouble = "";
  let port: string | undefined;

  async function start(...more: readonly string[]): Promise<string> {
    port ??= String(await freePort());
    trouble = "";
    const words = ["open-design-round", "--round", roundFile, "--port", port, "--json", ...more];
    const started = spawn(process.execPath, [toolbox, "--root", repository, ...words], {
      cwd: folder,
      env: {
        ...process.env,
        ...(round.isBlind && { PATH: pathWithMagick(folder, pictureSize) }),
        XDG_CONFIG_HOME: join(folder, "no-settings"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    program = started;
    started.stdout.on("data", (piece) => {
      said += piece;
    });
    started.stderr.on("data", (piece) => {
      trouble += piece;
    });
    await until(
      () => trouble.includes("Ctrl+C") || started.exitCode !== null,
      () => "the page opens",
    );
    if (started.exitCode !== null) {
      throw new Error(trouble);
    }
    return /http:\S+/.exec(trouble)?.[0] ?? "";
  }
  async function stop(): Promise<void> {
    if (program && program.exitCode === null) {
      const ended = once(program, "exit");
      program.kill("SIGTERM");
      await ended;
    }
  }
  after(async () => {
    await stop();
    rmSync(folder, { recursive: true, force: true });
  });
  const events = (): HeardEvent[] =>
    said
      .trim()
      .split(/\n(?=\{)/)
      .filter(Boolean)
      .map((event) => JSON.parse(event));
  const answer = (): DesignAnswer | undefined => {
    try {
      return JSON.parse(readFileSync(answerFile, "utf8"));
    } catch {
      return undefined;
    }
  };
  return {
    folder,
    roundFile,
    answerFile,
    change: (next: DesignRound) => writeFileSync(roundFile, JSON.stringify(next)),
    history: () =>
      readFileSync(answerFile.replace(/json$/, "history.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    start,
    stop,
    said: (): string => trouble,
    events,
    answer,
    verdicts: (): Record<string, string> =>
      Object.fromEntries(
        (answer()?.questions ?? []).flatMap(({ id: question, options }) =>
          options.flatMap(({ id, verdict }) => (verdict ? [[`${question}/${id}`, verdict]] : [])),
        ),
      ),
    put(file: string, content: string | Uint8Array): void {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    },
    saved(place: string, isRight: (own: AnsweredOption) => boolean): Promise<void> {
      const [question = "", option = ""] = place.split("/");
      const own = (): AnsweredOption | undefined => {
        const now = answer();
        return now && optionIn(now, { question, option });
      };
      return until(
        () => {
          const now = own();
          return now !== undefined && isRight(now);
        },
        () => `${place} is saved. The file has ${JSON.stringify(own())}`,
      );
    },
    kept: (isRight: (now: DesignAnswer) => boolean): Promise<void> =>
      until(
        () => {
          const now = answer();
          return now !== undefined && isRight(now);
        },
        () => `this answer is kept. The file has ${JSON.stringify(answer())}`,
      ),
    heard: (isRight: (one: HeardEvent) => boolean): Promise<void> =>
      until(
        () => events().some(isRight),
        () => `this event. Heard so far: ${said}`,
      ),
  };
}
