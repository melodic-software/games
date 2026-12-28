import { createServer } from "node:http";

const [, , port, slowWater = ""] = process.argv;

const page = `<!doctype html><title>Frog Hop</title><p id="does">nothing</p><p id="keys"></p><p id="done"></p>
<script type="module">
  const { answerDesignRound } = await import(new URLSearchParams(location.search).get("look-round"));
  const [does, keys, done] = document.querySelectorAll("p");
  const tell = (words) => { does.textContent = words; };
  const prepare = async ({ water }) => {
    if (water === "${slowWater}") {
      tell("prepares " + water);
      await new Promise((ready) => setTimeout(ready, 800));
    }
    if (water === "missing") {
      throw new Error("Nobody painted this water.");
    }
    done.textContent += water + " ";
  };
  const talk = answerDesignRound({
    begin: async (variant, startsAt, moment = "any moment") => {
      await prepare(variant);
      tell("begins " + JSON.stringify(variant) + " at " + startsAt + ", " + moment);
    },
    change: async (variant) => {
      await prepare(variant);
      tell("goes on as " + JSON.stringify(variant));
    },
    press: (command) => tell("obeys " + command),
    rest: () => tell("rests"),
  });
  addEventListener("keydown", ({ key }) => {
    keys.textContent += key;
    if (key === "[" || key === "]") {
      talk.escape(key === "[");
    }
  });
  for (let frame = 0; frame < 60; frame += 1) {
    await new Promise(requestAnimationFrame);
    keys.style.marginLeft = frame + "px";
    talk.loading(frame / 60, "Filling the stream");
  }
  talk.ready();
</script>`;

createServer((_request, response) => {
  response.setHeader("content-type", "text/html").end(page);
}).listen(Number(port), "127.0.0.1");
