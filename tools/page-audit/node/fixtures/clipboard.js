const from = document.querySelector("#from");
from.value = `Copied at ${innerWidth}`;
from.addEventListener("focus", () => from.select());
document.querySelector("#to").addEventListener("paste", ({ clipboardData }) => {
  const pasted = clipboardData.getData("text");
  if (pasted !== from.value) {
    throw new Error(`${pasted}, and pasted at ${innerWidth}`);
  }
  document.querySelector("#pasted").hidden = false;
});
