declare module "gltf-validator" {
  interface Issue {
    readonly code: string;
    readonly message: string;
    readonly severity: number;
    readonly pointer?: string | undefined;
  }
  export function validateBytes(
    data: Uint8Array,
    options: {
      readonly uri: string;
      readonly externalResourceFunction: (address: string) => Promise<Uint8Array>;
    },
  ): Promise<{ readonly issues: { readonly messages: Issue[] } }>;
}
