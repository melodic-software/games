const moving = document.querySelector("#moving");
const pixelsPerMillisecond = 0.5;
const travel = 1500;

function move(now) {
  moving.style.translate = `${(now * pixelsPerMillisecond) % travel}px`;
  requestAnimationFrame(move);
}
requestAnimationFrame(move);

document.querySelector("#play").addEventListener("click", () => {
  const context = new AudioContext();
  const tone = new OscillatorNode(context, { frequency: 440 });
  tone.connect(new GainNode(context, { gain: 0.5 })).connect(context.destination);
  tone.start();
});
