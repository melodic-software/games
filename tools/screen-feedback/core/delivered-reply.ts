import type { DeliveredReply } from "./annotation.ts";

const nameOfUuid = "urn:uuid:";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const needsText = { "in-progress": false, done: false, question: true, declined: true } as const;
const isStatus = (status: unknown): status is DeliveredReply["status"] =>
  typeof status === "string" && Object.hasOwn(needsText, status);

function iriOf(name: "id" | "inReplyTo", given: unknown): string {
  const id = String(given).replace(nameOfUuid, "");
  if (!uuid.test(id)) {
    throw new TypeError(`"${name}" of a reply is a UUID in small letters, not "${given}".`);
  }
  return nameOfUuid + id;
}

export function readDeliveredReply(given: Readonly<Record<string, unknown>>): DeliveredReply {
  const { status, text } = given;
  const ids = { id: iriOf("id", given["id"]), inReplyTo: iriOf("inReplyTo", given["inReplyTo"]) };
  if (!isStatus(status)) {
    throw new TypeError(`"status" of a reply is one of ${Object.keys(needsText).join(", ")}.`);
  }
  if (typeof text === "string" && text.trim()) {
    return { ...ids, status, text };
  }
  if (status === "question" || status === "declined") {
    throw new TypeError(`A reply with the status "${status}" needs a "text".`);
  }
  return { ...ids, status };
}
