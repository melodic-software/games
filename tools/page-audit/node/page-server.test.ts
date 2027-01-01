import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createWebServer } from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { dirname, join } from "node:path";
import { describe, type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import type { Given } from "../commands/capture.ts";
import {
  newRepository,
  patiently,
  scratch,
  toolbox,
  tryPage,
  withChromium,
  withNetwork,
} from "./fixtures/try-page.ts";
import { answers, type PageServer, startServer } from "./page-server.ts";

function newTemporaryFolder(name: string): string {
  const folder = join(scratch, name);
  mkdirSync(folder);
  return folder;
}
const temporary = newTemporaryFolder("path with spaces");
process.env["TMPDIR"] = temporary;

const url = "http://localhost:{port}/";
const program = fileURLToPath(import.meta.resolve("./fixtures/visit-counter.ts"));
const serveWith = (fault = ""): string =>
  `"${process.execPath}" "${program}" --port {port} --data "{data}" --fault "${fault}"`;

const findProcesses = (words: string): string[] =>
  spawnSync("pgrep", ["-f", "--", words], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
const findServers = (folder: string): string[] => findProcesses(`${folder}/capture-data-`);

test("a server starts in the folder that it was given", withNetwork, async () => {
  const folder = newTemporaryFolder("home-of-server");
  const serve = `pwd >&2; test {port} && exit 3`;
  await using cleanUp = new AsyncDisposableStack();
  const server = await startServer(
    { url, serve, patienceMilliseconds: 10_000, startsIn: folder },
    cleanUp,
  );
  assert.equal(await server.waitUntilReady(), false);
  assert.ok((await server.describeProblem())?.endsWith(`It said: ${folder}`));
});

test("a server that cannot start for want of free files is told", withNetwork, () => {
  const starter = fileURLToPath(import.meta.resolve("./fixtures/start-without-free-files.ts"));
  const limited = `ulimit -n 80; exec "${process.execPath}" "${starter}"`;
  const { stdout, stderr } = spawnSync("sh", ["-c", limited], { encoding: "utf8" });
  assert.match(stdout, /before it began: spawn sh EMFILE/, stderr);
});

test("no other program gets the port of a server by chance", withNetwork, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const findPort = async () => {
    const server = await startServer(
      { url, serve: "true {port}", patienceMilliseconds: 1 },
      cleanUp,
    );
    return Number(new URL(server.url).port);
  };
  const range = readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8");
  const [firstAutomatic = 0] = range.split(/\s/).map(Number);
  const port = await findPort();
  assert.ok(port < firstAutomatic);

  const other = createServer();
  cleanUp.defer(() => void other.close());
  const takenAnyway = () => undefined;
  await once(other.listen(port + 1), "listening").catch(takenAnyway);
  assert.notEqual(await findPort(), port + 1);
});

async function describeAfter(
  serve: string,
  act: (server: PageServer) => Promise<unknown> = async () => {},
  patienceMilliseconds = 10_000,
): Promise<string | undefined> {
  await using cleanUp = new AsyncDisposableStack();
  await using server = await startServer({ url, serve, patienceMilliseconds }, cleanUp);
  if (await server.waitUntilReady()) {
    await act(server);
  }
  return await server.describeProblem();
}

const describeOnceEnded = (test: TestContext, server: PageServer): Promise<string> =>
  test.waitFor(
    async () => {
      const problem = await server.describeProblem();
      assert.ok(problem);
      return problem;
    },
    { interval: 20, timeout: 10_000 },
  );

const visit = (server: PageServer) => fetch(server.url).then((response) => response.text());

test(
  "A page with a name of its own was waited for until the patience ended.",
  withNetwork,
  async ({ mock }) => {
    await using server = createWebServer((_, response) => response.end("ours"));
    await once(server.listen(0, "127.0.0.1"), "listening");
    const { port } = server.address() as AddressInfo;
    const realFetch = globalThis.fetch;
    const patience = AbortSignal.timeout(5000);
    mock.method(globalThis, "fetch", async (place: string, options: RequestInit) => {
      if (place.includes("kites")) {
        await once(options.signal as AbortSignal, "abort");
        throw new Error("No answer about this name");
      }
      return realFetch(place, options);
    });
    assert.ok(await answers(`http://kites.localhost:${port}/`, patience));
    assert.equal(patience.aborted, false);
  },
);

test("a page that sets a cookie and leads back to itself is an answer", withNetwork, async () => {
  assert.equal(await describeAfter(serveWith("wants a cookie")), undefined);
});

test("the folder for what is saved is one word, also without quotes", withNetwork, async () => {
  for (const words of ["--data {data}", "--data={data}", '"--data={data}"']) {
    const serve = serveWith().replace('--data "{data}"', words);
    const problem = await describeAfter(serve, async (server) => {
      assert.match(await visit(server), /Saved/);
    });
    assert.equal(problem, undefined);
  }
});

test("the folder is one word beside other text, and quotes keep their meaning", async () => {
  const words = String.raw`{data} {data}/map \'{data} 'in {data} now' "in {data} now" "\"{data}"`;
  const problem = await describeAfter(`(printf '<%s>' ${words}); exit 3`);
  const said = problem?.replaceAll(/\/[^<>\s]*path with spaces\/capture-data-\w+/g, "{data}") ?? "";
  assert.match(said, /: <{data}><{data}\/map><'{data}><in {data} now><in {data} now><"{data}>$/);
});

test("a temporary folder that a shell could execute is refused, and left empty", async (test) => {
  test.after(() => {
    process.env["TMPDIR"] = temporary;
  });
  const serve = `printf '<%s>' "{data}"; sh -c 'printf "<%s>" "{data}"'; exit 3`;
  for (const name of ["$(echo ran)", "`echo ran`", 'one " quote', "one ' quote", "one; echo ran"]) {
    const folder = newTemporaryFolder(name);
    process.env["TMPDIR"] = folder;
    await assert.rejects(describeAfter(serve), { message: /Set TMPDIR/, exitCode: 2 }, name);
    assert.deepEqual(readdirSync(folder), []);
  }
  for (const name of ["größer than+1", "v1.2_a@b=c,d%"]) {
    const folder = newTemporaryFolder(name);
    process.env["TMPDIR"] = folder;
    const problem = await describeAfter(serve);
    assert.equal(problem?.split(folder).length, 3, name);
  }
});

test("a server may start others, and they end with it", withNetwork, async () => {
  const both = `sh -c '${serveWith("never answers")}' & sh -c '${serveWith()}'`;
  assert.equal(await describeAfter(both, visit), undefined);
});

test("a server that leaves its group does not hold up what started it", withNetwork, async () => {
  const own = newTemporaryFolder("left-its-group");
  const leave = `require("node:child_process").spawn(process.argv[1], process.argv.slice(2), { detached: true, stdio: "inherit" })`;
  const serve = `"${process.execPath}" -e '${leave}' ${serveWith()}`;
  const start = `
    const { startServer } = await import(${JSON.stringify(import.meta.resolve("./page-server.ts"))});
    const given = { url: "${url}", serve: process.env.SERVE, patienceMilliseconds: 10_000 };
    await using server = await startServer(given, new AsyncDisposableStack());
    process.exitCode = (await server.waitUntilReady()) ? 0 : 1;`;
  const { status } = spawnSync(process.execPath, ["--input-type=module", "-e", start], {
    env: { ...process.env, TMPDIR: own, SERVE: serve },
    timeout: 15_000,
  });
  const left = findServers(own);
  for (const id of left) {
    process.kill(Number(id));
  }
  assert.equal(status, 0);
  assert.equal(left.length, 1);
});

describe("servers that each wait for something else", { concurrency: 2 }, () => {
  describe("a server that has a fault", { concurrency: 4, ...withNetwork }, () => {
    test("a server that ends early is told, with its own words", async () => {
      const problem = await describeAfter(serveWith("ends early"));
      assert.match(problem ?? "", /ended with exit code 1 before it answered.*no map/s);
    });

    test("a server that never answers is told, with its own words", async () => {
      const problem = await describeAfter(serveWith("never answers"), undefined, 3_000);
      assert.match(problem ?? "", /did not answer at \S+{port}\/ within 3 .*Still drawing/s);
    });

    test("a server that ends halfway is told, with its own words", async (test) => {
      const problem = await describeAfter(serveWith("ends halfway"), async (server) => {
        await visit(server);
        await describeOnceEnded(test, server);
      });
      assert.match(problem ?? "", /ended with exit code 7 during the capture.*The map is gone/s);
    });

    const speakLate = "(sleep 0.3; printf ' and the lamp is out' >&2) &";

    test("last words that arrive after the end are told, if it ended before it answered", async () => {
      const problem = await describeAfter(`printf 'The map is gone' >&2; ${speakLate} exit 1`);
      assert.match(problem ?? "", /before it answered.*: The map is gone and the lamp is out$/s);
    });

    test("last words that arrive after the end are told, if it ended during the capture", async (test) => {
      const serve = `${serveWith("ends halfway")}; code=$?; ${speakLate} exit $code`;
      await describeAfter(serve, async (server) => {
        await visit(server);
        const problem = await describeOnceEnded(test, server);
        assert.match(problem, /during the capture.*: The map is gone and the lamp is out$/s);
      });
    });

    test("a process that left the group and keeps the output open does not hold up what is told", async (test) => {
      const keepOutputOpen = "setsid sh -c 'echo $$; exec sleep 60' &";
      const start = performance.now();
      const problem = await describeAfter(`${keepOutputOpen} exit 1`);
      const duration = performance.now() - start;
      const left = Number(/It said: (\d+)$/.exec(problem ?? "")?.[1]);
      assert.ok(left > 0, problem);
      test.after(() => process.kill(left));
      assert.ok(duration < 10_000, `told after ${duration} ms`);
    });

    test("a server whose shell reports a signal is told with the name of the signal", async () => {
      const problem = await describeAfter("(exit 143)");
      assert.match(problem ?? "", /ended by SIGTERM before it answered/);
    });

    test("a server that ends as planned is no problem", async (t) => {
      const problem = await describeAfter(serveWith("ends as planned"), async (server) => {
        await visit(server);
        const itself = `visit-counter.ts --port ${new URL(server.url).port} `;
        await t.waitFor(() => assert.deepEqual(findProcesses(itself), []), patiently);
        await pause(100);
      });
      assert.equal(problem, undefined);
    });
  });

  describe("a capture that brings its own server", { concurrency: 5, ...withChromium }, () => {
    const tryServer = (serve: string, different: Partial<Given> = {}) =>
      tryPage("", { url, serve, size: "640x480,800x600", ...different });

    test("with {data}, each size gets a server of its own, with nothing saved yet", async () => {
      const { errors, pictures } = await tryServer(serveWith());
      assert.deepEqual(errors, []);
      assert.equal(pictures.length, 2);
    });

    test("without {data}, one server gets the visits of all sizes", async () => {
      const serve = serveWith().replace("{data}", newTemporaryFolder("saved-by-one-server"));
      const { errors, pictures } = await tryServer(serve);
      assert.equal(pictures.length, 2);
      assert.equal(errors.length, 1, "a second server would bring one more visit");
      assert.match(errors[0] ?? "", /^2 came before at http:\/\/localhost:\{port\}\//);
    });

    test("what is wrong with the server is told once for all sizes", async () => {
      const { errors, pictures } = await tryServer(serveWith("ends early"));
      assert.deepEqual(pictures, []);
      assert.equal(errors.length, 1);
      assert.match(errors[0] ?? "", /^The server ended/);
    });

    test("what a server saved and nobody may delete is a warning, not the end", async (test) => {
      test.after(() => {
        for (const folder of globSync(join(temporary, "capture-data-*/locked"))) {
          chmodSync(folder, 0o700);
          rmSync(dirname(folder), { recursive: true });
        }
      });
      const lock = `mkdir -p "{data}/visits" "{data}/locked/map" && chmod a-w "{data}/locked"`;
      const serve = `${lock} && ${serveWith().replace("{data}", "{data}/visits")}`;
      const { errors, pictures, warnings } = await tryServer(serve);
      assert.deepEqual(errors, []);
      assert.equal(pictures.length, 2);
      const told = warnings.filter((warning) => /afterwards failed\..*capture-data-/.test(warning));
      assert.equal(told.length, 2);
    });

    for (const signal of ["SIGTERM", "SIGKILL"] as const) {
      test(`a capture that gets ${signal} takes the server with it`, async (t) => {
        const own = newTemporaryFolder(signal);
        const words = ["--root", newRepository(), "capture", "--url", url, "--serve", serveWith()];
        const child = spawn(
          process.execPath,
          [toolbox, ...words, "--folder", join(own, "pictures"), "--wait", "60000"],
          { stdio: "ignore", env: { ...process.env, TMPDIR: own } },
        );
        const ended = once(child, "close");
        await t.waitFor(() => assert.notDeepEqual(findServers(own), []), patiently);
        child.kill(signal);
        await ended;
        await t.waitFor(() => assert.deepEqual(findServers(own), []), patiently);
      });
    }
  });
});

test("none of these servers is left, and nothing that they saved", withNetwork, () => {
  assert.deepEqual(findServers(temporary), []);
  assert.deepEqual(
    readdirSync(temporary).filter((name) => name.startsWith("capture-data-")),
    [],
  );
});

test("an address and a command that do not fit together are refused", async () => {
  for (const different of [
    { serve: "node serve.ts", url },
    { serve: "node serve.ts {port}", url: "http://localhost:5173" },
    { url },
  ]) {
    await assert.rejects(tryPage("", different), { message: /\{port\}/, exitCode: 2 });
  }
});
