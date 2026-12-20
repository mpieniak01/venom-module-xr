import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

test("left X/Y and right A/B stay on their own side even when grips cross", async () => {
  const bundle = await build({
    entryPoints: ["web-next/guide.ts"],
    bundle: true,
    format: "esm",
    write: false,
    nodePaths: ["build/qa/node_modules"],
  });
  const { guideOffset } = await import(
    "data:text/javascript;base64," +
      Buffer.from(bundle.outputFiles[0].contents).toString("base64")
  );
  for (const width of [0.09, 0.23]) {
    for (const lateral of [-0.3, 0, 0.3]) {
      assert.ok(lateral + guideOffset(true, lateral, width) < -width / 2);
      assert.ok(lateral + guideOffset(false, lateral, width) > width / 2);
    }
    assert.equal(guideOffset(true, -0.3, width), 0);
    assert.equal(guideOffset(false, 0.3, width), 0);
  }
});
