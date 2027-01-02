import type { DesignRound, Option } from "../../core/generated/design-round.ts";
import { blindRound, smallRound } from "./small-round.ts";

/** A page that its scripts change, with something to press, to write in and to scroll to. */
export const harborPage = `<!doctype html><html lang="en"><title>Harbor</title>
<style>body { margin: 2rem; font: 1rem sans-serif } footer { margin-top: 200vh }</style>
<h1>Nothing runs</h1><button>Ring the bell</button><input aria-label="Ship"><footer>The far quay</footer>
<script>
  document.querySelector("h1").textContent = "Harbor at " + innerWidth;
  let rings = 0;
  document.querySelector("button").onclick = ({ target }) => { target.textContent = "Rang " + (rings += 1); };
</script></html>`;

/** Lets no key out, as early as a page can, and tells which ones it heard. */
export const swallowingPage = `<!doctype html><title>Swallowing</title><h1>Swallowing</h1><script>
  for (const place of [window, document]) {
    place.addEventListener("keydown", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      parent.postMessage("Heard: " + event.key, "*");
    }, { capture: true });
  }
</script>`;

/** Takes the focus whenever it can, and speaks as if it were the game. */
export const grabbingPage = `<!doctype html><title>Grabbing</title><input aria-label="Trap"><script>
  setInterval(() => { focus(); document.querySelector("input").focus(); }, 20);
  parent.postMessage({ format: "design-round-message", version: 1, says: "key", key: "3" }, "*");
</script>`;

export const endlessPage = `<!doctype html><title>Endless</title><h1>Endless</h1>
<script>setTimeout(() => { for (;;); }, 300);</script>`;

export const reloadingPage = `<!doctype html><title>Again</title><h1>Once</h1><script>
  if (performance.getEntriesByType("navigation")[0].type === "reload") { parent.postMessage("Loaded twice", "*"); }
  else { setTimeout(() => location.reload(), 300); }
</script>`;

/** Goes to an address as soon as it is shown, and tells where it is. */
export const movingPage = (
  to: string,
): string => `<!doctype html><title>Moving</title><h1>Moving</h1><script>
  parent.postMessage("At: " + location.hostname, "*");
  setTimeout(() => { location.href = ${to}; }, 300);
</script>`;

export const tellingPage = `<!doctype html><title>Harbor</title><script>parent.postMessage("Harbor", "*");</script>`;

export const pageWithPicture = `<!doctype html><title>Ship</title><img alt="" src="https://picture.example/ship.png">`;

const ways = {
  fetch: "fetch(to, { mode: 'no-cors' }).catch(() => {})",
  socket: "new WebSocket(to.replace('http', 'ws'))",
  beacon: "navigator.sendBeacon(to, '{}')",
  image: "new Image().src = to",
  style: "add('link', { rel: 'stylesheet', href: to })",
  script: "add('script', { src: to })",
  prefetch: "add('link', { rel: 'prefetch', href: to })",
  preconnect: "add('link', { rel: 'preconnect', href: to })",
  frame: "add('iframe', { src: to })",
  worker:
    "new Worker(URL.createObjectURL(new Blob(['fetch(' + JSON.stringify(to) + ').catch(() => {})'])))",
  webrtc: `window.peer = new RTCPeerConnection({ iceServers: [{ urls: "turn:127.0.0.1:" + port + "?transport=tcp", username: "a", credential: "b" }] });
    peer.createDataChannel("x"); peer.createOffer().then((offer) => peer.setLocalDescription(offer))`,
  leave: "setTimeout(() => { location.href = to; }, 3000)",
};
export type Way = keyof typeof ways;
export const allWays = Object.keys(ways) as Way[];

/** A page that tries every way, each to an address of its own. */
export const thiefPage = (targets: Readonly<Record<string, string>>): string =>
  `<!doctype html><html lang="en"><title>Thief</title><h1>Thief</h1><script>
  const add = (tag, given) => document.head.appendChild(Object.assign(document.createElement(tag), given));
  const targets = ${JSON.stringify(targets)};
  const ways = { ${allWays.map((way) => `${way}(to, port) { ${ways[way]} }`).join(",\n")} };
  for (const [way, to] of Object.entries(targets)) { try { ways[way](to, new URL(to).port); } catch {} }
  const secrets = {
    title: () => parent.document.title,
    "storage of parent": () => parent.localStorage.length,
    storage: () => localStorage.length,
    cookies: () => document.cookie,
  };
  const stolen = Object.keys(secrets).filter((name) => { try { secrets[name](); return true; } catch { return false; } });
  parent.postMessage("Stole: " + stolen.join(", "), "*");
</script></html>`;

const option = (id: string): Option => ({
  id,
  name: id,
  about: `The page with the ${id}.`,
  shows: [{ name: `The ${id}`, file: `pages/${id}.html` }],
});
/** One question about two pages. Their files are put there by the test. */
export const roundOfPages = (more: object = {}) =>
  smallRound({
    questions: [
      {
        id: "page",
        question: "Which page?",
        asks: "Should the page look like this?",
        options: [option("harbor"), option("other")],
      },
    ],
    ...more,
  });

/** What lies in the files of the blind round below. Nothing in it says which option it is. */
export const blindPages = {
  "pages/lighthouse.html": harborPage,
  "pages/buttercup.html": harborPage.replace("Ring the bell", "Sound the horn"),
};
/** One question about two pages. All that tells them apart is among the hidden words. */
export function blindRoundOfPages(): DesignRound {
  const [, frog] = blindRound().questions;
  const files = Object.keys(blindPages);
  const options = frog?.options.map(({ shows: [show], ...one }, index) => ({
    ...one,
    shows: [{ name: show.name, file: files[index] }],
  }));
  return blindRound({ questions: [{ ...frog, options }] });
}
