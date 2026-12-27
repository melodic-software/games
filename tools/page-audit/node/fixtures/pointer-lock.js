const isTheBrowsersOwn = String(Element.prototype.requestPointerLock).includes("[native code]");

document.querySelector("#lock").addEventListener("click", () => {
  if (isTheBrowsersOwn) {
    throw new Error("The real mouse would be locked");
  }
  document.body.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  const isLocked = document.pointerLockElement === document.body;
  document.querySelector("#locked").hidden = !isLocked;
  document.querySelector("#released").hidden = isLocked;
});
