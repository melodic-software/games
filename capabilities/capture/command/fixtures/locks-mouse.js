const isTheBrowsersOwn = String(Element.prototype.requestPointerLock).includes("[native code]");

document.querySelector("#lock").addEventListener("click", () => {
  if (isTheBrowsersOwn) throw new Error("The real mouse would be locked");
  document.body.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  document.querySelector("#locked").hidden = document.pointerLockElement !== document.body;
});
addEventListener("keydown", () => document.exitPointerLock());
