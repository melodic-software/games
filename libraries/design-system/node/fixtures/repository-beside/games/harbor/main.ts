import { make, openScreen, tokenOf } from "@melodic-software/design-system";

const styles = [new URL("../../custom-tokens.css", import.meta.url).href];
const { add, host, ready } = openScreen({ name: "harbor", styles });
await ready;
const letters = [...document.fonts].map(({ status }) => status);
add(make("p", {}, [tokenOf(host, "paint"), ...letters].join(" ")));
