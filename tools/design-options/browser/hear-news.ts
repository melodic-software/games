const againMilliseconds = 3000;

/**
 * Hears each time the program behind this page tells something at an address. A browser connects
 * again by itself after a broken line, but never after another answer, such as one from a round that
 * used the same port in between. This does. Ends with the function that it gives back.
 */
export function hearNews(address: string, heard: (news: string) => void): () => void {
  let source: EventSource;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function connect(): void {
    source = new EventSource(address);
    source.addEventListener("message", ({ data }) => heard(data));
    source.addEventListener("error", () => {
      if (source.readyState === EventSource.CLOSED) {
        timer = setTimeout(connect, againMilliseconds);
      }
    });
  }
  connect();
  return () => {
    clearTimeout(timer);
    source.close();
  };
}
