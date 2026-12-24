import type { Reveal } from "./messages.ts";

export const pictureAddress = (id: string): string => `/pictures/${id}`;

/** Something that the page sends to the program behind it. */
export const send = (
  address: "visits" | "rankings" | "finish",
  content: object,
  keepalive = false,
): Promise<Response> =>
  fetch(`/${address}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(content),
    keepalive,
  });

export const askResult = async (): Promise<Reveal> => (await fetch("/result")).json();
