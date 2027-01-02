import type { Browser } from "../../core/details.ts";

interface Brands {
  readonly brands: readonly { readonly brand: string; readonly version: string }[];
  readonly platform: string;
}
const engine = "Chromium";
const noBrand = /not.*brand/i;
const namesInAgent: readonly (readonly [RegExp, string])[] = [
  [/ Firefox\/(\d+)/, "Firefox"],
  [/ Chrome\/(\d+)/, engine],
  [/ Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari\//, "Safari"],
];
const nameIn = (userAgent: string): string =>
  namesInAgent.flatMap(([pattern, name]) => {
    const version = pattern.exec(userAgent)?.[1];
    return version ? [`${name} ${version}`] : [];
  })[0] ?? userAgent;
let graphics: string | undefined;

function readGraphics(): string {
  const canvas = new OffscreenCanvas(1, 1).getContext("webgl");
  const names = canvas?.getExtension("WEBGL_debug_renderer_info");
  const name = canvas?.getParameter(names?.UNMASKED_RENDERER_WEBGL ?? canvas.RENDERER);
  canvas?.getExtension("WEBGL_lose_context")?.loseContext();
  return typeof name === "string" ? name : "";
}

export function browserNow(zoom: number | undefined): Browser {
  const { userAgentData, userAgent, language } = navigator as Navigator & {
    readonly userAgentData?: Brands;
  };
  graphics ??= readGraphics();
  const brands = userAgentData?.brands.filter(({ brand }) => !noBrand.test(brand)) ?? [];
  const known = brands.find(({ brand }) => brand !== engine) ?? brands[0];
  return {
    name: known ? `${known.brand} ${known.version}` : nameIn(userAgent),
    platform: userAgentData?.platform || navigator.platform,
    language,
    colorScheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    ...(zoom !== undefined && { zoom }),
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    ...(graphics && { graphics }),
  };
}
