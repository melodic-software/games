import { createServer } from "node:http";

const page = `<!doctype html><title>Frog Hop</title><p id="does">nothing</p><p id="keys"></p>
<script type="module">
  const { answerLookRound } = await import(new URLSearchParams(location.search).get("look-round"));
  const [does, keys] = document.querySelectorAll("p");
  const tell = (words) => { does.textContent = words; };
  const talk = answerLookRound({
    begin: (variant, startsAt, moment = "any moment") =>
      tell("begins " + JSON.stringify(variant) + " at " + startsAt + ", " + moment),
    change: (variant) => tell("goes on as " + JSON.stringify(variant)),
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
}).listen(Number(process.argv[2]), "127.0.0.1");
