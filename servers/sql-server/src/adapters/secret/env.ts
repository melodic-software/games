const UNEXPANDED = /^\$\{[^}]*\}$/u;

export interface EnvSecretRef {
  readonly env: string;
}

export interface EnvSecretDescription {
  readonly kind: "env";
  readonly variable: string;
}

export interface EnvSecretProvider {
  resolve(ref: EnvSecretRef): Promise<string>;
  describe(ref: EnvSecretRef): EnvSecretDescription;
}

export const createEnvSecretProvider = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): EnvSecretProvider => ({
  async resolve(ref: EnvSecretRef): Promise<string> {
    const name = ref.env;
    const value = env[name];
    if (typeof value !== "string" || value === "" || UNEXPANDED.test(value)) {
      throw new Error(`variable ${name} is not set in the server environment`);
    }
    return value;
  },
  describe: (ref: EnvSecretRef): EnvSecretDescription => ({ kind: "env", variable: ref.env }),
});
