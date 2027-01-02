import type { Offered } from "../core/check-request.ts";
import type { AgentSession } from "../core/contracts.ts";
import type { OpenSettings } from "../core/open-settings.ts";
import type { forAgent } from "./for-agent/for-agent.ts";
import type { ordinaryTabs } from "./ordinary-tabs.ts";
import type { Response } from "./responses.ts";
import type { headedBrowserWindow } from "./window.ts";

export interface SessionForCommand {
  readonly agent: AgentSession;
  readonly settings: OpenSettings;
  readonly window: ReturnType<typeof headedBrowserWindow>;
  readonly ordinary: Pick<ReturnType<typeof ordinaryTabs>, "url" | "isAt">;
  urlNow(): string | undefined;
  now(): Promise<
    Awaited<ReturnType<AgentSession["read"]>> & { readonly tell: ReturnType<typeof forAgent> }
  >;
  toolNow(): Response["answer"];
}

export interface SliceCommand<Asked extends { readonly word: string }> {
  readonly word: Asked["word"];
  readonly most: number;
  readonly help: string;
  parse(
    given: readonly string[],
    options: { readonly page?: string; readonly screenshot?: string },
    offered: Offered,
  ): Asked | Promise<Asked>;
  run(asked: Asked, session: SessionForCommand): Promise<Response>;
}
