import { leadsOut } from "../core/plan.ts";

const before = /^(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i;
const first = `<script>{
  addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      parent.postMessage(${JSON.stringify(leadsOut)}, "*");
    }
  }, { capture: true });
  const { execCommand } = Document.prototype;
  Document.prototype.execCommand = function (name, ...more) {
    return !/^(?:copy|cut)$/i.test(name) && execCommand.call(this, name, ...more);
  };
  delete Navigator.prototype.clipboard;
}</script>`;

/** The page with a script of ours before its own, so that Esc leads back whatever it does with the keys. A browser has no policy for that, nor one for the clipboard that both engines know. */
export function framedPage(page: string): string {
  const [start = ""] = before.exec(page) ?? [];
  return start + first + page.slice(start.length);
}
