export interface SqlToken {
  readonly kind: "word" | "string" | "ident" | "number" | "punct";
  readonly value: string;
  readonly start?: number;
  readonly end?: number;
}

export declare function tokenize(
  sql: string,
  options?: { readonly strict?: boolean; readonly offsets?: boolean },
): SqlToken[];
