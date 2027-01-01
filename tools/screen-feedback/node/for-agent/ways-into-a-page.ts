import { scriptOfTool } from "../http-handler.ts";

export const waysIntoPage = `How the tool gets into a page:
  "open" brings it into any page, and neither the page nor its repository has to change.
  A dev server can bring it along, in whichever browser the person uses. "open" is not needed then:
      when a page is shown, listen in the same working copy. With Vite, in vite.config.js:
        import { screenFeedbackForVite } from "./.shared-files/tools/tools/screen-feedback/node/vite-plugin.ts";
        export default { plugins: [screenFeedbackForVite()] };
      A build holds nothing of it. Another server in Node gives the answers of node/http-handler.ts to
      serveLocally(), and its pages load ${scriptOfTool} with the first script tag, only while
      developing. It works on this computer, over http: no other device reaches it.
      <tools> is a checkout of https://github.com/melodic-software/tools after "npm ci". Or fetch a
      part of it with shared-files.json, with "package.json", "package-lock.json", "libraries" and
      "tools/screen-feedback" as its "paths", and install what it needs there:
        npm ci --prefix <tools> --workspace tools/screen-feedback --omit=dev --ignore-scripts
  A page that is online loads a script, and no agent hears it: a service gets what is sent.
        node <tools>/tools/screen-feedback/node/build-hosted.ts public/screen-feedback.js
        <script src="/screen-feedback.js" data-repository="example/app"></script>
      Put all files that it writes beside each other. Each comment is one POST in JSON to
      /v1/intake, or to what data-endpoint says: "id", "repository" and "message", and where they
      fit "targetNumber", "pagePath", "viewport" and "attachments". The same id can come again:
      store it once, and answer with a status of 200 to 299 and any JSON.
      With data-issue-number="12" it is about that issue. Whoever may read the repository can read
      what is sent, so the person should know it: data-notice="Everybody can read this."
  A page that draws on a canvas is one thing to the tool, until it sets globalThis.screenFeedback
      with "objects", "pause" or "screenshot": browser/adapter.ts says how.`;
