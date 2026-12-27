const freeze = () => {
  while (true) {}
};
const { hash } = location;
if (hash === "#at-a-key") {
  addEventListener("keydown", freeze);
} else if (hash === "#after-an-answer") {
  const starts = window.captureFrameStarts;
  const splice = () => {
    setTimeout(freeze);
    return starts.splice(0);
  };
  window.captureFrameStarts = { splice };
} else {
  setTimeout(freeze, 200);
}
