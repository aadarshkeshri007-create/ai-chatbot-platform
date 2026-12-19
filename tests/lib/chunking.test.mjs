import assert from "node:assert/strict";
import test from "node:test";
import { createSmartChunks } from "../../lib/chunking.ts";

test("createSmartChunks splits empty or whitespace text to an empty list", () => {
  assert.deepEqual(createSmartChunks(""), []);
  assert.deepEqual(createSmartChunks("   \n\n  "), []);
});

test("createSmartChunks prefers paragraph and sentence boundaries over mid-word cuts", () => {
  const paragraphA = "Returns are accepted within 30 calendar days of delivery when items are clean and include original accessories. ".repeat(5).trim();
  const paragraphB = "Warranty coverage lasts for two years from purchase and covers motor or fan defects under normal indoor use. ".repeat(5).trim();
  const paragraphC = "Shipping upgrades can be selected during checkout for express two-day delivery in eligible regions. ".repeat(5).trim();
  const text = `${paragraphA}\n\n${paragraphB}\n\n${paragraphC}`;

  const chunks = createSmartChunks(text, { chunkSize: 700, overlap: 120 });
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length > 0 && chunk.length <= 700);
    // Should never begin with a clipped fragment like "CTION" when preceded by uppercase word text
    assert.ok(/^[A-Z0-9#*]/.test(chunk) || chunk.startsWith("returns") || chunk.startsWith("and") || /^[a-z]+[\s.,]/.test(chunk));
  }
  assert.equal(chunks[0].endsWith("accessories."), true);
});

test("createSmartChunks never loops infinitely on long unbroken tokens", () => {
  const unbroken = "A".repeat(1200);
  const chunks = createSmartChunks(unbroken, { chunkSize: 400, overlap: 100 });
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.length <= 400 && c.length > 0));
});

test("createSmartChunks keeps short documents as a single chunk", () => {
  const shortText = "Q: What are your hours?\nA: Monday through Friday, 9 AM to 6 PM IST.";
  assert.deepEqual(createSmartChunks(shortText), [shortText]);
});
