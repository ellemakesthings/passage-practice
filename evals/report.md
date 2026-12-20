# Eval report

30 OpenStax passages across 6 subjects, v1 vs v2. Generator and judge: `claude-sonnet-5-5` via `claude -p`. One run per passage per version, so small differences are noise.

| Metric | v1 · first draft | v2 · after eval |
|---|---|---|
| Passages | 30 | 30 |
| Questions written | 120 | 120 |
| Ready to hand out⁰ | 36 / 120 (30%) | 73 / 120 (61%) |
| Correct and settled by the passage¹ | 120 / 120 (100%) | 119 / 120 (99%) |
| Sets passing all format checks | 30 / 30 | 30 / 30 |
| Quote found verbatim in passage | 120 / 120 (100%) | 120 / 120 (100%) |
| Judge's blind answer matches key | 120 / 120 (100%) | 120 / 120 (100%) |
| Answerable from passage alone | 120 / 120 (100%) | 119 / 120 (99%) |
| Distractor plausibility, mean of 1 to 5 | 2.35 | 2.87 |
| Questions with weak distractors (1 or 2) | 76 / 120 (63%) | 28 / 120 (23%) |
| Key is the clearly longest option² | 44 / 120 (37%) | 28 / 120 (23%) |
| Wrong options with absolutes the key lacks³ | 37 / 120 (31%) | 35 / 120 (29%) |
| Key mostly copied from the quote's words⁴ | 91 / 120 (76%) | 24 / 120 (20%) |
| Stem leans on "the passage" | 71 / 120 (59%) | 21 / 120 (18%) |
| Key position A / B / C / D | 30 / 59 / 27 / 4 | 30 / 30 / 30 / 30 |
| Mean generation time | 6.0 s | 9.7 s |

⁰ Correct and settled (¹), distractor plausibility 3 or higher, and the key is not the giveaway longest option.
¹ Passes every format check, the judge's blind answer matches the key, and the judge says the passage alone settles it.
² The key is more than 25% longer than every other option. Test-wise students pick the longest answer.
³ A wrong option says always/never/only/completely/etc. and the key does not: a giveaway.
⁴ Over 60% of the key's words (4+ letters) appear in the source sentence, so students can match words instead of understanding.

## v1 · first draft: questions that failed something (0)


## v2 · after eval: questions that failed something (1)

- **economics-3**: Suppose a city's nurse salary is set below equilibrium. Using the logic of the example of an above-equilibrium salary, what would you expect?
  - needs outside knowledge. Judge: "Requires extrapolation to below-equilibrium case, which the passage doesn't state; it's a logical inversion though."

