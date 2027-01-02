const encoder = new TextEncoder();

/** Tells a page each time something happens, for as long as it listens. What listens gives back how it ends. */
export function newsOf(listen: (tell: (news: string) => void) => () => void): Response {
  let stop: (() => void) | undefined;
  const news = new ReadableStream<Uint8Array>({
    start(line) {
      line.enqueue(encoder.encode(": listening\n\n"));
      stop = listen((told) => line.enqueue(encoder.encode(`data: ${told}\n\n`)));
    },
    cancel: () => stop?.(),
  });
  return new Response(news, { headers: { "content-type": "text/event-stream" } });
}
