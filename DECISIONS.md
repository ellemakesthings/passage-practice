# Decisions

A log of what was decided while building this, where Claude Code wrote the code, and where its output was wrong and how that was caught. Only things that happened in this build are listed.

## How it was built

Claude Code (Claude Opus 5.5) wrote nearly all of the code from a one-page brief: the extension, `core.js`, the eval runner, the judge prompt, the report builder, the OpenStax fetcher, the dev preview and these docs. The brief fixed the scope, the eval design and the design bar. Every claim here was checked by running something or by looking at a screenshot. Prompt v2 was written only after reading the v1 results.

## Decisions

**One shared module.** Prompts, schema, checks and exporters live in `extension/lib/core.js`, a plain ES module that Chrome and Node both import without a build step. The eval runs the same `buildRequest` and `checkQuestion` the extension ships, so a number in the report describes the product, not a copy of it. It sits inside `extension/` because Chrome cannot load files outside the extension folder; an early layout had it at `shared/` and was moved before the extension was first loaded.

**Structured outputs, not "please return JSON".** Requests use `output_config.format` with a JSON schema. Count limits (3 to 5 questions, exactly 4 options) are checked in code rather than in the schema, so a bad count is visible in the report instead of hidden.

**Model: Claude Sonnet 5.5, effort medium.** The brief asked for the current Sonnet. Opus 5.5 and Haiku 5.5 are in the Settings menu. The evals hold model and effort fixed so only the prompt changes between versions.

**Bring your own key, direct from the browser.** Simplest thing that works for one person. The cost is that the key lives in the browser; INSTALL.md says so and says what a shared deployment would do instead.

**The judge answers blind.** A judge asked "is this key correct?" tends to agree. Here the judge sees the passage and the options but not the key, picks its own answer, and the runner compares. It also rates whether the passage alone settles the question and how tempting the wrong options are (1 to 5).

**Evals ran through `claude -p`.** There is no Anthropic API key on the machine this was built on, so the runner falls back to Claude Code's print mode with the same system prompt, schema, model and effort. The SDK path (used when `ANTHROPIC_API_KEY` is set) is written and imports cleanly but has **not been run**. The browser's direct `fetch` call has also **not been run** against the live API for the same reason. Before the full run, a single `claude -p` call was tested with `--setting-sources ""` and hooks disabled, because the builder's own Claude Code setup has a hook that reads every reply aloud; 240 calls would otherwise have talked the whole time.

**Key position is fixed in code.** v1 put the correct answer at B 49% of the time and at D 3% of the time. Rather than ask the model to vary it, `balanceKeys` moves each key to a position from a shuffled A-B-C-D cycle, seeded by the passage, so a set is reproducible. Result in v2: exactly 30 / 30 / 30 / 30.

## Where the output was wrong, and how it was caught

1. **The first headline metric was useless.** The checks in the brief (quote verbatim, one valid key, no duplicates, judge agrees, answerable) scored v1 at 120 / 120. Reading the questions showed why: they were correct but trivial. Wrong options like "The variables are completely unrelated" and keys lifted word for word from the source sentence. Quality measures were added after seeing v1: distractor plausibility as the headline, "key copied from the quote's words", "key is the longest option", "stem leans on the passage", giveaway absolutes. **Caveat:** these were defined after looking at v1's output, so they measure what was seen to go wrong. They were applied identically to both versions from the cached results.
2. **v2's absolutes rule did nothing.** The prompt tells the model not to use "always / never / only" as giveaways. The rate went from 31% to 29%. Spot-checking showed the regex is also noisy (it flags "offset by only a few months", which is fine). Left as an open problem, reported as not fixed.
3. **v2 traded a little correctness for harder questions.** One "apply the idea" question (economics-3, nurse salaries set below equilibrium) asks the student to reverse the passage's example; the judge got the right answer but said the passage does not state it. That is the cost of asking for application questions, and it shows up as 119 / 120 settled.
4. **Same model judges itself.** Sonnet 5.5 writes and judges. Self-preference bias would inflate both versions about equally, but the absolute numbers should be read with that in mind. A different judge model is one flag away (`--judge-model`).
5. **v1 asked for "3 to 5" but the user message said "Write 4".** Every set came back with 4. Harmless for the comparison (both versions got the same message), but it means the 3 and 5 paths in the panel were only exercised by the unit tests.
6. **Question numbers wrapped at panel width.** At the side panel's real width (about 400 px) "QUESTION 1" broke onto two lines when a question had two flags. Caught in the 400 px screenshot, fixed with `white-space: nowrap` and top-aligned flags, rechecked.
7. **Invented text in the showcase page.** The first version of `dev/showcase.html` had a second paragraph written by Claude, styled as if it came from the textbook under a real OpenStax heading. Caught on rereading before the screenshot was taken; replaced with grey placeholder bars, and the README says so.
8. **Icon font.** The first icon build named a font ImageMagick does not have and produced no glyph; the command's own error output caught it, and the icons were rebuilt from Arial Bold.

## Not verified

- Loading the unpacked extension in Chrome and the right-click flow end to end. The panel and settings pages were rendered and clicked through in a normal tab with a mocked `chrome.*` API (approve, edit and save, the empty state, no console errors); `chrome.contextMenus` and `chrome.sidePanel.open` were not exercised.
- Any live call to `api.anthropic.com` from the extension, and the eval's SDK path.
- Langfuse tracing: written against the public ingestion API, never sent (no keys).
- Variance: one run per passage per version.
