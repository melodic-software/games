/** The shape of engine.json. Its schema explains each field. */
export interface Engine {
  readonly name: string;
  readonly namesInCode: string[];
  readonly project: {
    readonly file: string;
    readonly mustMatch: string;
    readonly example: string;
    readonly isJson?: boolean;
    readonly provesEngine: boolean;
  };
  readonly leftovers: string[];
  readonly linksToolsFrom?: string[];
  readonly toolFile?: string;
  readonly othersCode?: string[];
  readonly longFiles?: string[];
  readonly rules: PlayRule[];
  readonly neverPublish?: Forbidden[];
  readonly versionCheck?: string[];
  readonly downloads?: Record<string, Record<string, Download>>;
  readonly open: {
    readonly command: string[];
    readonly mustNotSay?: string[];
  }[];
  readonly blockedWhen?: string[];
  readonly notChecked: string[];
}

export interface PlayRule {
  readonly files: string[];
  readonly comments?: string;
  readonly mayNotUse?: { readonly pattern: string; readonly because: string }[];
  readonly mustHave?: { readonly pattern: string; readonly because: string }[];
  readonly imports?: { readonly pattern: string; readonly allowed: string };
}

export interface Forbidden {
  readonly what: string;
  readonly files?: string[];
  readonly words?: string[];
  readonly fix: string;
}

interface Download {
  readonly address: string;
  readonly sha512: string;
  readonly program: string;
}
