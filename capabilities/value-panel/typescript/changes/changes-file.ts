import type { ValueBook } from "../book/value-book.ts";
import type { Changes } from "../generated/changes.ts";

/** What is changed now, as a file to keep or to send. Its roles are those that the book was given. */
export const changesOf = (
  book: ValueBook,
  { subject, why }: Pick<Changes, "subject" | "why">,
): Changes => ({
  format: "changes",
  version: 1,
  subject,
  at: new Date().toISOString(),
  by: book.by,
  why,
  changes: book.changed(subject).map(({ id, at, ...rest }) => ({
    value: id,
    ...rest,
    at: new Date(at).toISOString(),
  })),
});
