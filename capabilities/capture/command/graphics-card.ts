import type { Browser } from "playwright-core";

export interface GraphicsReport {
  readonly devices: readonly { readonly deviceString: string }[];
  readonly featureStatus?: { readonly gpu_compositing?: string };
  readonly auxAttributes?: { readonly glRenderer?: string };
}

const softwareRenderers = /swiftshader|llvmpipe|softpipe|basic render/i;

export function nameGraphicsCard({
  devices,
  featureStatus,
  auxAttributes,
}: GraphicsReport): string | null {
  const renderer = auxAttributes?.glRenderer ?? "";
  const drawsWithCard =
    featureStatus?.gpu_compositing === "enabled" && !softwareRenderers.test(renderer);
  if (!drawsWithCard) {
    return null;
  }
  const inUse = devices.find(({ deviceString }) => deviceString && renderer.includes(deviceString));
  return inUse?.deviceString ?? renderer;
}

/** Chrome's own answer. A page can ask for a card that did not draw it. */
export async function findGraphicsCard(browser: Browser): Promise<string | null> {
  const session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send("SystemInfo.getInfo");
  await session.detach();
  return nameGraphicsCard(gpu as GraphicsReport);
}

function describeOwnCard(): string | undefined {
  const pen = document.createElement("canvas").getContext("webgl2");
  return pen?.getParameter(pen.RENDERER);
}

/** Only what a page is told, which is often the family of the card. For browsers that answer nobody else. */
export async function askPageForGraphicsCard(browser: Browser): Promise<string | null> {
  const page = await browser.newPage();
  try {
    const renderer = await page.evaluate(describeOwnCard);
    return renderer && !softwareRenderers.test(renderer) ? renderer : null;
  } finally {
    await page.close();
  }
}
