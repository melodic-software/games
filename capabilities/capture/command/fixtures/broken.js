requestAnimationFrame(function fail() {
  requestAnimationFrame(fail);
  throw new Error("The ship has no engine");
});
setTimeout(() => {
  throw new Error("The wing fell off late");
}, 1_500);
