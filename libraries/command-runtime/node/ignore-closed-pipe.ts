function throwUnlessClosed(error: NodeJS.ErrnoException): void {
  if (error.code !== "EPIPE") {
    throw error;
  }
}

/** Lets a command end without an error when its reader has left, such as "head". Its work goes on. */
export function ignoreClosedPipe(): void {
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", throwUnlessClosed);
  }
}
