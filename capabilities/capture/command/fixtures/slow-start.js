addEventListener("keydown", ({ timeStamp }) => {
  if (timeStamp < 1_000) {
    throw new Error("A key was pressed before the page was ready");
  }
});
