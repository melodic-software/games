import assert from "node:assert/strict";
import { test } from "node:test";

import { nameGraphicsCard } from "./graphics-card.ts";

const strong = { deviceString: "Example Graphics 1000" };
const builtIn = { deviceString: "Plain(R) Graphics" };

function nameFor(renderer: string, compositing = "enabled", devices = [builtIn, strong]) {
  return nameGraphicsCard({
    devices,
    featureStatus: { gpu_compositing: compositing },
    auxAttributes: { glRenderer: renderer },
  });
}

test("the card that draws is named, not another one in the computer", () => {
  assert.equal(
    nameFor("ANGLE (Example, Example Graphics 1000 (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    strong.deviceString,
  );
  assert.equal(nameFor("Unlisted 7", "enabled", [{ deviceString: "" }]), "Unlisted 7");
});

test("drawing in software has no graphics card", () => {
  assert.equal(
    nameFor(
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver-5.0.0)",
      "disabled_software",
    ),
    null,
  );
  assert.equal(
    nameFor(
      "ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0)",
    ),
    null,
  );
  assert.equal(nameFor(strong.deviceString, "disabled_software"), null);
  assert.equal(nameGraphicsCard({ devices: [strong] }), null);
});
