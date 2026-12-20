# Passage → Practice

Highlight a passage on any page, right-click, choose **Make practice questions**. A side panel shows 3 to 5 multiple-choice questions, each with an answer key, wrong options written to tempt a student who skimmed, and the exact line from the passage it tests. You approve, edit or regenerate each one, then export the approved set as Markdown, CSV or JSON.

![The extension's side panel next to a highlighted OpenStax passage](docs/screenshot.jpg)

It is built for the person who has to stand behind the questions: an instructor or an author. Every question shows its evidence, and the panel flags anything it can check without a model: a quote that is not really in the passage, duplicate options, "all of the above", and a correct answer that gives itself away by being the longest option.

## What is in the repo

| Path | What it is |
|---|---|
| `extension/` | The Chrome extension (Manifest V3, no build step). Load it unpacked. |
| `extension/lib/core.js` | The one shared module: prompts v1 and v2, the output schema, the deterministic checks, key balancing and the exporters. The extension and the eval harness both import it, so the evals test exactly what ships. |
| `extension/lib/api.js` | The single network call, straight from the browser to `api.anthropic.com` with your own key. |
| `evals/` | 30 OpenStax passages across 6 subjects, the runner, the judge, the report builder and every cached result. |
| `evals/report.md`, `evals/report.html` | v1 vs v2, with the failures listed. |
| `DECISIONS.md` | What was decided, where Claude Code did the work, what it got wrong and how that was caught. |
| `dev/` | A fake `chrome.*` API and a tiny server so the panel can be previewed and screenshotted in a normal tab. |

## The eval, in one table

Generator and judge: Claude Sonnet 5.5. 30 passages, 4 questions each, one run per version (so small gaps are noise). The judge answers each question blind from the passage before it is scored; it never sees the key.

| Metric | v1 · first draft | v2 · after eval |
|---|---|---|
| **Ready to hand out** (correct, settled by the passage, plausible wrong options, key not the longest) | **36 / 120 (30%)** | **73 / 120 (61%)** |
| Correct and settled by the passage | 120 / 120 | 119 / 120 |
| Quote found verbatim in the passage | 120 / 120 | 120 / 120 |
| Distractor plausibility, mean of 1 to 5 | 2.35 | 2.87 |
| Weak distractors (judge scored 1 or 2) | 63% | 23% |
| Correct option copied from the source sentence's own words | 76% | 20% |
| Key is the clearly longest option | 37% | 23% |
| Stem leans on "the passage" | 59% | 18% |
| Key position A / B / C / D | 30 / 59 / 27 / 4 | 30 / 30 / 30 / 30 |
| Wrong options with absolutes the key lacks | 31% | 29% (not fixed) |
| Mean generation time | 6.0 s | 9.7 s |

v1 was never wrong; it was easy. Its questions were look-ups you could answer by matching words, with wrong options nobody would pick. v2 asks for paraphrased keys and misconception-based distractors, and moves the answer key in code instead of asking the model to vary it. It doubled the share of questions ready to hand to a class. It did not fix giveaway absolutes, it still lets the longest option be the key about a quarter of the time, and one of its "apply this idea" questions went past what the passage supports. Those are the next things to work on. Full report: [`evals/report.md`](evals/report.md).

## Run it

See [INSTALL.md](INSTALL.md). Short version: Chrome → `chrome://extensions` → Developer mode → Load unpacked → pick `extension/`, then add your Claude API key in Settings.

## How to extend

- **Change the prompt.** Add `v3` to `PROMPTS` in `extension/lib/core.js`, run `node evals/run.mjs --versions v3`, then `node evals/report.mjs`. The report compares every version that has results. Pick the default in `extension/lib/api.js` (`SETTINGS_DEFAULTS.version`) only after the numbers say so.
- **Add a check.** Deterministic checks live in `checkQuestion` in `core.js`; add an issue code there and a label in `ISSUE_TEXT` (`panel.js`) and `ISSUE_LABELS` (`evals/report.mjs`). It shows up in the panel and the report at once. Add a unit test in `evals/tools/core.test.mjs` (`npm test`).
- **Add question types.** Extend `SCHEMA` (say, a `type` field for true/false or short answer), then the renderer in `panel.js` and the exporters. Keep `checkQuestion` honest about what it can verify for each type.
- **Different source material.** Swap `evals/passages.json` for your own passages (same fields). `evals/tools/fetch_openstax.py` shows how the current set was pulled.
- **Tracing.** Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` (and `LANGFUSE_HOST` if self-hosted) before running the evals and every generation is logged to Langfuse with its checks and judge scores as metadata. Without them, tracing is off.
- **Export to an LMS.** `toQTILite` writes a plain JSON item list. A full QTI 2.1 XML exporter would sit next to it in `core.js`.

## Sources and license

Test passages: OpenStax, CC BY 4.0, listed one by one in [`evals/SOURCES.md`](evals/SOURCES.md). The screenshot shows an OpenStax *Psychology 2e* paragraph in a mock page; the grey bars are placeholders, not book text.
