const received = [];
window.received = received;
const downAt = {};

addEventListener("keydown", ({ code, timeStamp }) => {
  downAt[code] = timeStamp;
});
addEventListener("keyup", ({ code, timeStamp }) =>
  received.push({ key: code, milliseconds: timeStamp - downAt[code] }),
);
addEventListener("click", ({ target }) => received.push({ clicked: target.id }));
addEventListener("pointerdown", ({ clientX, clientY }) => {
  downAt.pointer = { clientX, clientY, moves: 0 };
});
addEventListener("pointermove", () => {
  if (downAt.pointer) {
    downAt.pointer.moves += 1;
  }
});
addEventListener("pointerup", ({ clientX, clientY }) => {
  const { clientX: fromX, clientY: fromY, moves } = downAt.pointer;
  if (moves > 0) {
    received.push({ draggedFrom: [fromX, fromY], draggedTo: [clientX, clientY], moves });
  }
  downAt.pointer = undefined;
});
document
  .querySelector("#play")
  .addEventListener("click", () => document.querySelector("#name").focus());
