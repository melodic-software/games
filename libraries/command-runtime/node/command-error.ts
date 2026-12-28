export function refuse(message: string): never {
  throw Object.assign(new Error(message), { exitCode: 2 });
}
