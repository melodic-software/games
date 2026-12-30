type Pen = CanvasRenderingContext2D;

/** The marks as they stand in the window now, for a picture that is ready later. */
export function drawMarks(root: ShadowRoot): (pen: Pen) => void {
  const lines = [...root.querySelectorAll<SVGPathElement>(".marks .line path")].map((path) => {
    const { stroke, strokeWidth, fill, display } = getComputedStyle(path);
    const isShown = display !== "none" && path.getClientRects().length > 0;
    return { path: isShown ? (path.getAttribute("d") ?? "") : "", stroke, strokeWidth, fill };
  });
  const pins = [...root.querySelectorAll<HTMLElement>(".marks .pin:not([hidden])")].map((pin) => {
    const { backgroundColor, color, fontWeight, fontSize, fontFamily } = getComputedStyle(pin);
    const font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const { x, y, width, height } = pin.getBoundingClientRect();
    return { words: pin.textContent, backgroundColor, color, font, x, y, width, height };
  });
  return (pen) => {
    pen.lineCap = "round";
    pen.lineJoin = "round";
    for (const { path, stroke, strokeWidth, fill } of lines) {
      const line = new Path2D(path);
      if (fill !== "none") {
        pen.fillStyle = fill;
        pen.fill(line);
      }
      pen.strokeStyle = stroke;
      pen.lineWidth = Number.parseFloat(strokeWidth);
      pen.stroke(line);
    }
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    for (const { words, backgroundColor, color, font, x, y, width, height } of pins) {
      pen.fillStyle = backgroundColor;
      pen.beginPath();
      pen.roundRect(x, y, width, height, height / 2);
      pen.fill();
      pen.fillStyle = color;
      pen.font = font;
      pen.fillText(words, x + width / 2, y + height / 2);
    }
  };
}
