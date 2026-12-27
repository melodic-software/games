/** The styles of all parts. What comes later wins. Written out one by one, so a bundler finds each. */
export const partStyles: readonly URL[] = [
  new URL("../theme/tokens.css", import.meta.url),
  new URL("./overlay.css", import.meta.url),
  new URL("../controls/controls.css", import.meta.url),
  new URL("../tooltips/tooltip.css", import.meta.url),
  new URL("../controls/sliders/sliders.css", import.meta.url),
  new URL("../controls/zoom-view.css", import.meta.url),
  new URL("../loading-screen/loading-screen.css", import.meta.url),
  new URL("../autosave/autosave.css", import.meta.url),
];
