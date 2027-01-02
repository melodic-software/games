import { openInPage } from "../../../../browser/in-page.ts";

const colors = { "River at night": "teal", "Harbor at noon": "tan" };
for (const [name, color] of Object.entries(colors)) {
  const picture = new Image(600, 300);
  picture.alt = name;
  picture.id = name.split(" ")[0]?.toLowerCase() ?? "";
  picture.style.display = "block";
  picture.src = `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="${color}"/></svg>`;
  document.body.append(picture);
}
document.body.style.margin = "0";

openInPage({
  storageName: "attached page",
  destination: "nobody: copy the comments as text",
  delivery: () => ({
    outlivesPage: () => false,
    send: () => Promise.resolve({ status: "unknown" }),
  }),
});
