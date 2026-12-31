interface FakeSecretRef {
  readonly env?: string;
  readonly command?: readonly string[];
}

interface FakeSecretResolveOptions {
  readonly key?: string;
  readonly label?: string;
}

interface FakeSecretCall {
  readonly ref: FakeSecretRef;
  readonly key: string | undefined;
}

export interface FakeSecretProvider {
  readonly calls: FakeSecretCall[];
  resolve(ref: FakeSecretRef, options?: FakeSecretResolveOptions): Promise<string>;
  describe(ref: FakeSecretRef): { readonly kind: "command" | "env" };
}

export function createFakeSecretProvider(
  values: Readonly<Record<string, string>> = {},
): FakeSecretProvider {
  const calls: FakeSecretCall[] = [];
  return {
    calls,
    async resolve(ref: FakeSecretRef, options: FakeSecretResolveOptions = {}): Promise<string> {
      calls.push({ ref, key: options.key });
      const name = Array.isArray(ref.command) ? ref.command.join(" ") : (ref.env ?? "");
      if (!Object.hasOwn(values, name)) {
        throw new Error(`the secret ${options.label ?? "reference"} is not set`);
      }
      return values[name] as string;
    },
    describe: (ref: FakeSecretRef): { readonly kind: "command" | "env" } => ({
      kind: Array.isArray(ref.command) ? "command" : "env",
    }),
  };
}
