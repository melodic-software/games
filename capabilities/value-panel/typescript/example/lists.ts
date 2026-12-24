import type { Values } from "@melodic-software/value-panel";

export const kites = {
  format: "values",
  version: 1,
  subject: "kites",
  name: "Kites",
  values: {
    windSpeed: {
      kind: "number",
      label: "Wind speed",
      group: "Wind",
      help: "How far the kites lean and pull.",
      less: "They hang",
      more: "They pull",
      start: 9,
      now: 9,
      min: 2,
      max: 20,
      step: 0.1,
      unit: "m/s",
    },
    billow: {
      kind: "number",
      label: "Sail softness",
      group: "Kites",
      help: "How far the cloth fills and ripples.",
      start: 45,
      now: 45,
      min: 0,
      max: 100,
      step: 5,
      unit: "%",
    },
    tails: {
      kind: "choice",
      label: "Tails",
      group: "Kites",
      start: "ribbon",
      now: "ribbon",
      options: ["ribbon", "rope"],
      optionWords: ["Ribbon", "Knotted rope"],
      restart: true,
    },
    cloth: {
      kind: "choice",
      label: "Cloth",
      group: "Kites",
      help: "How much light comes through.",
      start: "nylon",
      now: "nylon",
      options: ["nylon", "silk", "paper"],
      optionWords: ["Nylon", "Painted silk", "Rice paper"],
    },
    gusts: { kind: "switch", label: "Gusts", group: "Wind", start: true, now: true },
  },
} satisfies Values;

export const paint = {
  format: "values",
  version: 1,
  subject: "paint",
  name: "Paint",
  values: {
    sail: { kind: "color", label: "Sail", group: "Colors", start: "#e0452a", now: "#e0452a" },
    trim: { kind: "color", label: "Trim", group: "Colors", start: "#f5bf45", now: "#f5bf45" },
  },
} satisfies Values;

export const sky = {
  format: "values",
  version: 1,
  subject: "sky",
  values: {
    light: {
      kind: "number",
      label: "Daylight",
      group: "Sky",
      less: "Night",
      more: "Noon",
      start: 40,
      now: 40,
      min: 0,
      max: 100,
      step: 1,
      unit: "%",
    },
  },
} satisfies Values;
