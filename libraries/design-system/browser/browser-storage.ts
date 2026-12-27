/** What the browser keeps for this page. It may refuse, because its storage is full or closed. */
export function tryStorage<Answer>(use: (storage: Storage) => Answer, otherwise: Answer): Answer {
  try {
    return use(localStorage);
  } catch {
    return otherwise;
  }
}
