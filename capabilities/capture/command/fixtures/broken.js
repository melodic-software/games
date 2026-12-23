requestAnimationFrame(function fail() {
  requestAnimationFrame(fail);
  throw new Error("The ship has no engine");
});
