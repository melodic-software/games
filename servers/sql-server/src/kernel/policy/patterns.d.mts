export declare function resolvedDefault(entry: {
  readonly databases: readonly string[];
  readonly defaultDatabase?: string;
}): string | undefined;

export declare function allowListItemReason(item: string): string | undefined;

export declare function compileAllowList(items: readonly string[]): (name: string) => boolean;
