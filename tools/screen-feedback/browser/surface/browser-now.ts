import type { Browser } from "../../core/details.ts";

interface Brands {
  readonly brands: readonly { readonly brand: string; readonly version: string }[];
  readonly platform: string;
}
const engine = "Chromium";
const noBrand = /not.*brand/i;
export function browserNow(zoom: number | undefined): Browser {
  const { userAgentData, userAgent, language } = navigator as Navigator & {
    readonly userAgentData?: Brands;
  };
  const brands = userAgentData?.brands.filter(({ brand }) => !noBrand.test(brand)) ?? [];
  const known = brands.find(({ brand }) => brand !== engine) ?? brands[0];
  return {
    name: known ? `${known.brand} ${known.version}` : userAgent,
    platform: userAgentData?.platform || navigator.platform,
    language,
    colorScheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    ...(zoom !== undefined && { zoom }),
  };
}
