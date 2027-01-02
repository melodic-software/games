import { pictureLimits } from "../../browser/deliveries/attach.ts";
import { scriptOfTool } from "../http-handler.ts";

export const waysIntoPage = `How the tool gets into a page:
  "open" brings it into any page, and neither the page nor its repository has to change.
  A dev server can bring it along, in whichever browser the person uses. Nobody runs "open" then: the
      session begins when a page is loaded, and you listen in the same working copy. With Vite:
        // vite.config.js
        import { screenFeedbackVitePlugin } from "./.shared-files/tools/tools/screen-feedback/node/vite-plugin.ts";
        export default { plugins: [screenFeedbackVitePlugin()] };
      What lies in a frame is a point in that frame; only "open" names the thing itself. A build holds
      nothing of it. Another server in Node gives the answers of node/http-handler.ts to
      serveLocally(), and its pages load ${scriptOfTool} with the first script tag, only while
      developing. serveLocally() lets a page run no scripts until the Response of that page has a
      "content-security-policy" of its own; "" allows all. It works on this computer, over http: no other device reaches it.
      .shared-files/tools is a part of https://github.com/melodic-software/tools that shared-files.json
      fetches: "package.json", "package-lock.json", "libraries" and "tools/screen-feedback" are its
      "paths". A whole checkout does as well. It needs Node 24, and its packages once:
        npm ci --prefix .shared-files/tools --workspace tools/screen-feedback --omit=dev --ignore-scripts
      What is said is kept in the folder of this user, not in the repository.
  A page that is online loads one script, and a service gets what is sent. No agent hears it there, and
      the person sees a reply only with data-replies:
        node .shared-files/tools/tools/screen-feedback/node/build-hosted.ts public/screen-feedback.js
        <script src="/screen-feedback.js" data-repository="example/app"></script>
      The other files that it writes belong beside that one. Each comment is one POST in JSON to
      /v1/intake, or to the address in data-endpoint. On another site, that address has to allow this
      one, with cookies and the header content-type (CORS).
        {"id":"<uuid>","repository":"example/app","message":"Wider","pagePath":"/","viewport":"1280x720",
         "targetNumber":12,"attachments":[{"filename":"picture-1.png","mimeType":"image/png","bytesBase64":"..."}],
         "pageState":{"level":3}}
      "id", "repository" and "message" are always there, "targetNumber" with data-issue-number="12",
      "pageState" when the page hands over its state (browser/adapter.ts),
      and at most ${pictureLimits.most} pictures of ${pictureLimits.mostBytes / 1024 / 1024} MB each, as PNG or WebP. What a
      camera wrote into a photo, such as the place, is gone. The same "id" can come again: store it once. Any JSON with
      a status of 200 to 299 accepts it; 400, 413 or 422 refuses it, and everything else is tried again.
      "pageState" leads back to the moment of the comment: open the page at "pagePath" and run
        globalThis.screenFeedback.state.restore(pageState)
      A service that keeps it says so in its answer: {"pageState":true}. Without that the console shows
      one error, and the comments after it come without the data and say so. A service that refuses
      "pageState" gets the comment without it. Of a page that is left, large
      parts follow: pictures in an entry with "-pictures" after the "id", the state with "-state".
      data-replies="/v1/replies" is the address of an event stream (EventSource, with cookies) that
      brings the replies to the person. Each message is one reply, and "inReplyTo" is the "id"
      of the comment:
        data: {"id":"<new uuid>","inReplyTo":"<uuid>","status":"question","text":"Which one?"}
      "status" is in-progress, done, question or declined; the last two need "text". Send all replies to
      this person each time the stream opens: the same "id" is shown once. Only the service knows who
      asks: send nobody the replies to another person. The tool shows no reply to a comment that was not
      sent from this browser. A browser holds six connections to a site over HTTP/1.1, and each tab
      needs one: use HTTP/2, or close the stream and let "retry:" say when the browser asks again.
      The person should know who can read it: data-notice="Everybody can read this."
      data-request="/visit.json" and data-callouts="/hints.json" name files of the same site, written as
      for the commands request and callouts. build-hosted.ts checks them with --request and --callouts.
      An answer comes as a message too. Its first line is JSON with the id that the request has in
      your file, and below it stands for people what it is:
        {"request":"first-visit","isFinished":true,"answers":[{"question":"join","answer":"done"}]}
      For each question the newest answer counts. {"request":"first-visit","withdrawn":true} takes
      back what was answered.
  A page that draws on a canvas is one thing to the tool, until it says what it draws and how it stops.
      Each part may be left out, points and boxes are in pixels of the window:
        globalThis.screenFeedback = {
          objects: {
            // both give undefined when there is none
            hitTest: ({ x, y }) => ({ name: "Ship", box: { x: 200, y: 150, width: 120, height: 60 } }),
            getByName: (name) => ({ name, box: { x: 200, y: 150, width: 120, height: 60 } }),
          },
          subscribe: (changed) => { afterDrawing = changed; return () => { afterDrawing = undefined; }; },
          // call it after drawing a frame in which objects moved, and the marks follow
          pause: () => { stop(); return () => goOn(); },
          screenshot: async () => pngBlob, // the whole window, without what is private
        };
      On a 3D model, a comment stays on its spot when the objects also give an "anchor". It is yours, in
      any form of JSON, and comes back unchanged:
          objects: {
            hitTest: ({ x, y }) => ({ name: "Hull", box, anchor: { at: [1, 0, 2] } }),
            getByName: (name, { at }) =>
              ({ name, box: { ...onScreen(at), width: 0, height: 0 }, isHidden: isOnFarSide(at) }),
            show: (name, { at }) => turnTo(at), // a promise that ends when the model stands still
          },
      A rectangle, an ellipse, an arrow and a free drawing ask for several points and follow them all.
      A box of no width and height is a point. The tool takes away the mark of a place that is hidden,
      and calls "show" when a person asks for one that is not in sight.
      A page can also begin a comment itself, such as with a button "Comment on this" in a game:
          onReady: (feedback) => { begin = () => feedback.startComment({ name: "Ship", box }); },
      A page that is built with a bundler can keep the comments itself, such as with an answer that it
      has anyway. Nothing is sent then: browser/in-page.ts says how, at openInPage({ comments }).
      A page can also hand over its state, its values and its lists: browser/adapter.ts says how.
      The last one who writes globalThis.screenFeedback replaces the one before. A part that does not
      know the rest of the page sends itself instead, and goes away with its signal:
        const part = { lists, signal };
        const announce = () => dispatchEvent(new CustomEvent("screen-feedback:announce-part", { detail: part }));
        addEventListener("screen-feedback:request-parts", announce, { signal });
        announce();
      The panel of libraries/tuning-panel hands over the values that it shows, without your code.`;
