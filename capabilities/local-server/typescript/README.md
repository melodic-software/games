# local-server

Serves the page of a command, or takes what the page of a game sends. Only this computer gets an answer, and only our own page may send something.

```ts
import { fileAt, jsonFolder, pagesFrom, serveLocally } from "@melodic-software/local-server";

const kept = jsonFolder("kept");
await using server = await serveLocally({
  port: 4440,
  answers: {
    "GET /": pagesFrom({ folder: join(import.meta.dirname, "page"), start: "start.html" }),
    "GET /films/": ({ rest }) => fileAt(films.get(rest) ?? ""),
    "GET /kept/": ({ rest }) => kept.read(rest),
    "POST /kept/": async ({ rest, sent }) => {
      await kept.write(rest, sent);
      return { isKept: true };
    },
  },
});
console.error(`Open ${server.address}`);
await finished;
```

- **In a game that Vite serves,** the same answers are a plugin: `plugins: [forVite("keeps-films", { answers })]`.
- **The page sends JSON** and says so: `headers: { "content-type": "application/json" }`. Look at `sent` before you use it.
- **To say no in words for the person,** throw a `Refusal`. The page gets the words as plain text. Of any other error it learns nothing, and the reason stands where the program was started.
- **`jsonFolder` keeps one file for each name.** The page may choose the name, which can never be a path, and nothing else. `read` gives undefined if nothing was kept. `write` replaces the file in one step, so nobody ever reads half of it.
- **A GET must change nothing.** A link on any site can ask for it.
- **`openToAll`** names what the pages of other servers may read as well. Never name something private there.

## Who is kept out

| Try | Answer |
| --- | --- |
| Another computer | It cannot connect. In Vite with `--host`, it is refused |
| Another page in the same browser, also from another port of this computer | It reads nothing and changes nothing. Its links to our page work |
| A site that lets its own name point to this computer | Refused, because `Host` has to be our own name and port |
| A form on another site | Refused twice: by where it comes from, and because it is not JSON |
| An address, or a link on the disk, that leads out of a folder; a hidden file | There is nothing here |
| More than `largestBytes`, 2 MB if you say nothing | Refused, and never held in memory |
| A page or a drawing with a script, inside a folder that `fileAt` shows | Shown, but nothing in it runs |

The rules for pages follow the [Fetch Metadata](https://www.w3.org/TR/fetch-metadata/) headers of the W3C, with the `Origin` check that [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) asks for beside them.

**Not kept out:** programs on this computer, and other people who are signed in to it. A program can claim to be our page. Never put a tunnel or a proxy in front of this.
