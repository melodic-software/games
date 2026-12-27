# local-server

Serves the page of a command, or takes what the page of a game sends. Only this computer gets an answer, and only our own page may send something.

```ts
import { once } from "node:events";
import { join } from "node:path";
import { fileAt, jsonFolder, pagesFrom, serveLocally } from "@melodic-software/local-web-server";

const here = import.meta.dirname;
const films = new Map([["kite", join(here, "kite.webm")]]);
const kept = jsonFolder(join(here, "kept"));

await using server = await serveLocally({
  port: 4440,
  answers: {
    "GET /": pagesFrom({ folder: join(here, "page"), start: "start.html" }),
    "GET /films/": ({ rest }) => fileAt(films.get(rest)),
    "GET /kept/": ({ rest }) => kept.read(rest),
    "POST /kept/": async ({ rest, sent }) => {
      await kept.write(rest, sent);
      return { isKept: true };
    },
  },
});
console.error(`Open ${server.address}`);
await once(process, "SIGINT");
```

- **In a game that Vite serves,** the same answers are a plugin: `plugins: [forVite("keeps-films", { answers })]`. Do not switch on `https` there, or every save is refused. A browser trusts this computer without it.
- **In a server that already runs,** `sendAnswer({ answers }, request, response)` answers the requests that you hand to it.
- **The page sends JSON** and says so: `headers: { "content-type": "application/json" }`. Look at `sent` before you use it.
- **To say no in words for the person,** throw a `Refusal`. The page gets the words as plain text. Of any other error it learns nothing, and the reason stands where the program was started, as a warning of Node.
- **`jsonFolder` keeps one file for each name.** The page may choose the name, which can never be a path, and nothing else. `read` gives undefined if nothing was kept. `write` replaces the file in one step, so nobody ever reads half of it, and refuses to keep nothing. `within` gives a folder in the folder, under a name of the same kind.
- **A GET must change nothing.** A link on any site can ask for it.
- **`openToAll`** names what the pages of other servers may read as well. Never name something private there.

## The files of a page

`pagesFrom` serves every file in the folder of the page and in the folders that you add, except hidden ones.

- **TypeScript arrives as JavaScript.** Its types are taken out and nothing is built. What needs building, such as an `enum`, fails, and the reason stands where the program was started.
- **More folders have an address of their own.** With `folders: { core: join(here, "core") }`, a page at the bare address finds what it imports as `../core/wind.ts`.
- **Packages are found by their names.** Name each one that the page imports, and each one that those packages import:

  ```ts
  packages: {
    three: import.meta.resolve("three"),
    "three/addons/loaders/GLTFLoader.js": import.meta.resolve("three/addons/loaders/GLTFLoader.js"),
  }
  ```

  The page can load every file of these packages, as it lies on the disk. A package without JavaScript modules does not work: such a page belongs in Vite.
- **The page loads only from here.** Allow more by name, as in a [content security policy](https://www.w3.org/TR/CSP3/). A model that carries its own pictures needs `allows: { "img-src": ["blob:"], "connect-src": ["blob:"] }`, and WebAssembly needs `"script-src": ["'wasm-unsafe-eval'"]`.

## Who is kept out

| Try | Answer |
| --- | --- |
| Another computer | It cannot connect. In Vite with `--host`, it is refused |
| Another page in the same browser, also from another port of this computer | It reads nothing and changes nothing. Its links to our page work |
| A site that lets its own name point to this computer | Refused, because `Host` has to be our own name and port |
| A form on another site | Refused twice: by where it comes from, and because it is not JSON |
| An address that leads out of a folder, such as `/films/../keys` or `/films//etc/keys` | There is nothing here |
| In a folder of `pagesFrom`: a hidden file, or a link on the disk that leads to one or out of the folder | There is nothing here |
| More than `largestBytes`, 2 MB if you say nothing | Refused, and never held in memory |
| A page or a drawing with a script that `fileAt` shows | Shown, but nothing in it runs |

The rules for pages follow the [Fetch Metadata](https://www.w3.org/TR/fetch-metadata/) headers of the W3C, with the `Origin` check that [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) asks for beside them.

**`fileAt` keeps nobody out.** It shows any file you give it, a hidden one and a link too. So choose the file from a list of your own, as with `films` above, and never join an address to a folder.

**Not kept out:** programs on this computer, and other people who are signed in to it. A program can claim to be our page. Never put a tunnel or a proxy in front of this.
