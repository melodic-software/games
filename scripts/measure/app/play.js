const stage = document.querySelector("#stage");
const pen = stage.getContext("2d");
const ship = { name: "Ship", box: { x: 200, y: 150, width: 120, height: 60 } };
let isHeld = false;
let steps = 0;

function draw() {
  if (!isHeld) {
    steps += 1;
    stage.dataset.steps = String(steps);
  }
  const { x, y, width, height } = ship.box;
  const { left, top } = stage.getBoundingClientRect();
  pen.clearRect(0, 0, stage.width, stage.height);
  pen.fillStyle = "teal";
  pen.fillRect(x - left, y - top, width, height);
  requestAnimationFrame(draw);
}
draw();

const isInside = ({ x, y }, { box }) =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
globalThis.screenFeedback = {
  objects: {
    hitTest: (point) => (isInside(point, ship) ? ship : undefined),
    getByName: (name) => (name === ship.name ? ship : undefined),
  },
  pause() {
    isHeld = true;
    return () => {
      isHeld = false;
    };
  },
};
