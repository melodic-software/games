/** The styles of all parts. What comes later wins. Written out one by one, so a bundler finds each. */
export const partStyles: readonly URL[] = [
  new URL("./look/look.css", import.meta.url),
  new URL("./screen/screen.css", import.meta.url),
  new URL("./keys/keys.css", import.meta.url),
  new URL("./keys/tips.css", import.meta.url),
  new URL("./sliders/sliders.css", import.meta.url),
  new URL("./placing/zoom-place.css", import.meta.url),
  new URL("./loading/curtain.css", import.meta.url),
  new URL("./saving/saving.css", import.meta.url),
];
