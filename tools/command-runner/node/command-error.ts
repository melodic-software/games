/** The request was wrong: exit code 2. Say what to do instead. */
export function refuse(message: string): never {
  throw Object.assign(new Error(message), { exitCode: 2 });
}
