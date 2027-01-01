import type { Person } from "./person.ts";

export const faultsOfRows = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const controls = ".cap, .quiet, .lever, .field";
    const near = 0.5;
    const pen = new OffscreenCanvas(1, 1).getContext("2d");
    const isSeen = (one: Element): boolean =>
      one.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const nameOf = (one: Element): string =>
      one.ariaLabel ?? (one.textContent.trim().slice(0, 24) || one.className);

    function below(one: Element): number {
      const edges = getComputedStyle(one).boxShadow.split(/,(?![^(]*\))/);
      const hard = edges.map((edge) => {
        const [, down = "0", blur = "0"] = edge.match(/-?[\d.]+px/g) ?? [];
        return edge.includes("inset") || Number.parseFloat(blur) > 0 ? 0 : Number.parseFloat(down);
      });
      return Math.max(0, ...hard);
    }
    function drawn(one: Element): DOMRect {
      const { x, y, width, height } = one.getBoundingClientRect();
      return new DOMRect(x, y, width, height + below(one));
    }
    function baselineOf(one: Element): number | undefined {
      const reader = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
      while (pen && reader.nextNode()) {
        const text = reader.currentNode as Text;
        const holder = text.parentElement;
        if (holder && isSeen(holder) && text.data.trim() && !holder.closest("kbd, .count-badge")) {
          const range = new Range();
          range.selectNodeContents(text);
          const { bottom } = range.getBoundingClientRect();
          const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(holder);
          pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
          return bottom - pen.measureText(text.data).fontBoundingBoxDescent;
        }
      }
      return undefined;
    }
    const middle = (box: DOMRect): number => box.y + box.height / 2;
    const isRow = (one: Element): boolean => {
      const { display, flexDirection } = getComputedStyle(one);
      return display.endsWith("grid") || (display.endsWith("flex") && flexDirection === "row");
    };
    const inRow = (one: Element): Element[] => {
      if (one.matches(controls)) {
        return [one];
      }
      return isRow(one) ? [...one.children].filter(isSeen).flatMap(inRow) : [];
    };
    function linesIn(holder: Element): Element[][] {
      const lines: Element[][] = [];
      for (const one of inRow(holder)) {
        const box = drawn(one);
        const line = lines.find(([first]) => {
          const other = first ? drawn(first) : box;
          const shared = Math.min(box.bottom, other.bottom) - Math.max(box.y, other.y);
          return shared > Math.min(box.height, other.height) / 2;
        });
        if (line) {
          line.push(one);
        } else {
          lines.push([one]);
        }
      }
      return lines.filter(({ length }) => length > 1);
    }

    function differences(one: Element, other: Element): string[] {
      const [a, b] = [drawn(one), drawn(other)];
      const [words, otherWords] = [baselineOf(one), baselineOf(other)];
      const found: [string, number][] = [
        ["middle", middle(b) - middle(a)],
        ["baseline", words && otherWords ? otherWords - words : 0],
      ];
      if (one.matches(".cap") && other.matches(".cap")) {
        found.push(["upper edge", b.y - a.y], ["lower edge", b.bottom - a.bottom]);
      }
      return found
        .filter(([, by]) => Math.abs(by) > near)
        .map(
          ([what, by]) => `${what} of "${nameOf(other)}" ${by.toFixed(2)} from "${nameOf(one)}"`,
        );
    }
    function gapsIn(holder: Element): string[] {
      const wanted = Number.parseFloat(getComputedStyle(holder).columnGap) || 0;
      const boxes = [...holder.children].filter(isSeen).map((one) => ({ one, box: drawn(one) }));
      return boxes.flatMap(({ one, box }, at) => {
        const before = boxes[at - 1];
        if (
          !before ||
          before.box.bottom <= box.y ||
          !(one.matches(controls) && before.one.matches(controls))
        ) {
          return [];
        }
        const gap = box.x - before.box.right;
        const isSpread = gap > 3 * Math.max(wanted, 8);
        return Math.abs(gap - wanted) > near && !isSpread
          ? [`gap ${gap.toFixed(2)} for ${wanted.toFixed(2)} before "${nameOf(one)}"`]
          : [];
      });
    }
    function marginsIn(window: Element): string[] {
      const { paddingLeft, paddingRight } = getComputedStyle(window);
      const box = window.getBoundingClientRect();
      const left = box.x + Number.parseFloat(paddingLeft);
      const right = box.right - Number.parseFloat(paddingRight);
      return [...window.querySelectorAll(controls)].filter(isSeen).flatMap((one) => {
        const own = drawn(one);
        const over = Math.max(left - own.x, own.right - right);
        return over > near ? [`"${nameOf(one)}" ${over.toFixed(2)} in the margin`] : [];
      });
    }
    const windows = [...root.querySelectorAll(".desk, .editor, .own-window, .sheet")].filter(
      isSeen,
    );
    const holders = [...new Set(windows.flatMap((one) => [...one.querySelectorAll("*")]))].filter(
      (one) => isSeen(one) && isRow(one) && !one.matches(controls) && !one.closest(controls),
    );
    return [
      ...new Set([
        ...holders
          .flatMap(linesIn)
          .flatMap(([first, ...others]) =>
            others.flatMap((other) => (first ? differences(first, other) : [])),
          ),
        ...holders.flatMap(gapsIn),
        ...windows.flatMap(marginsIn),
      ]),
    ];
  });
