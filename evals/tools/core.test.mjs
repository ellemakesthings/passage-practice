// Unit tests for the deterministic parts of extension/lib/core.js.  npm test
import test from "node:test";
import assert from "node:assert/strict";
import { checkQuestion, checkSet, balanceKeys, longestIsKey, toCSV, toQTILite, toMarkdown } from "../../extension/lib/core.js";

const passage = "Mitochondria are often called the \u201cpowerhouses\u201d of the cell. They make ATP.";
const q = (over = {}) => ({
  stem: "What do mitochondria make?",
  options: ["ATP", "DNA", "Starch", "Lipids"],
  correct_index: 0,
  source_quote: "They make ATP.",
  explanation: "Stated directly.",
  ...over,
});

test("a clean question passes", () => assert.deepEqual(checkQuestion(q(), passage).issues, []));
test("curly quotes in the passage still match straight quotes", () =>
  assert.deepEqual(checkQuestion(q({ source_quote: 'often called the "powerhouses" of the cell' }), passage).issues, []));
test("a paraphrased quote fails", () =>
  assert.ok(checkQuestion(q({ source_quote: "Mitochondria produce ATP for the cell." }), passage).issues.includes("quote_not_verbatim")));
test("duplicate options fail, ignoring case and trailing period", () =>
  assert.ok(checkQuestion(q({ options: ["ATP", "atp.", "Starch", "Lipids"] }), passage).issues.includes("duplicate_options")));
test("all of the above fails", () =>
  assert.ok(checkQuestion(q({ options: ["ATP", "DNA", "Starch", "All of the above"] }), passage).issues.includes("of_the_above")));
test("key out of range fails", () => assert.ok(checkQuestion(q({ correct_index: 4 }), passage).issues.includes("key_out_of_range")));
test("set needs 3 to 5 questions", () => assert.ok(checkSet({ questions: [q(), q({ stem: "x" })] }, passage).issues.includes("count_out_of_range")));
test("longest-option cue", () => {
  assert.equal(longestIsKey(q({ options: ["Adenosine triphosphate, the cell's energy currency", "DNA", "Starch", "Lipids"] })), true);
  assert.equal(longestIsKey(q()), false);
});
test("balanceKeys keeps the key text and spreads positions evenly", () => {
  const qs = Array.from({ length: 8 }, (_, i) => q({ stem: `s${i}`, options: [`k${i}`, "b", "c", "d"] }));
  const out = balanceKeys({ questions: qs }, "seed").questions;
  out.forEach((x, i) => assert.equal(x.options[x.correct_index], `k${i}`));
  const counts = [0, 0, 0, 0];
  out.forEach((x) => counts[x.correct_index]++);
  assert.deepEqual(counts, [2, 2, 2, 2]);
  assert.deepEqual(balanceKeys({ questions: qs }, "seed"), balanceKeys({ questions: qs }, "seed"));
});
test("exports", () => {
  assert.match(toCSV([q({ stem: 'Say "hi"' })]), /"Say ""hi"""/);
  assert.equal(toQTILite([q()]).items[0].correct, "A");
  assert.match(toMarkdown([q()]), /Answer: A\. Stated directly\./);
});
