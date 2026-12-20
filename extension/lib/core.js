// Passage → Practice: the one module both the extension and the eval harness use.
// Plain ES module, no dependencies, so Chrome can import it as-is and Node can too.

export const MODEL = "claude-sonnet-5-5";

// The shape every generation must come back in. Used as the structured-output
// schema for the API call and as the contract the checks below enforce.
export const SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          stem: { type: "string", description: "The question itself." },
          options: {
            type: "array",
            items: { type: "string" },
            description: "Exactly four answer choices.",
          },
          correct_index: { type: "integer", description: "0-based index of the one correct option." },
          source_quote: {
            type: "string",
            description: "The sentence (or part of one) from the passage this question tests, copied exactly.",
          },
          explanation: { type: "string", description: "One line on why the key is right." },
        },
        required: ["stem", "options", "correct_index", "source_quote", "explanation"],
        additionalProperties: false,
      },
    },
  },
  required: ["questions"],
  additionalProperties: false,
};

// One schema for a single replacement question (the panel's Regenerate button).
export const ONE_SCHEMA = {
  type: "object",
  properties: { question: SCHEMA.properties.questions.items },
  required: ["question"],
  additionalProperties: false,
};

export const PROMPTS = {
  v1: {
    label: "v1 · first draft",
    system:
      "You write multiple-choice practice questions for students from a textbook passage. " +
      "Write 3 to 5 questions. Each has four options and one correct answer. " +
      "For each question, include the sentence from the passage that it tests.",
  },
  // v2 was written after reading the v1 eval run. Each rule maps to a v1 failure; see DECISIONS.md.
  v2: {
    label: "v2 · after eval",
    balanceKeys: true, // key position is spread in code after generation, not by asking the model
    system: [
      "You write multiple-choice practice questions that an instructor will hand to students after they read a textbook passage.",
      "",
      "Every question must be settled by the passage alone. A student who read it carefully gets it right; one who skimmed or holds a common misconception is tempted by a wrong option.",
      "",
      "Questions:",
      "- Write 3 to 5 questions, each testing a different idea in the passage.",
      "- Mix kinds: at most half should be direct recall. The rest ask the student to apply an idea to a new case, explain why something happens, or compare two things the passage describes. The passage must still settle the answer.",
      "- Do not start stems with \"According to the passage\" and do not mention \"the passage\" or \"the author\" unless the question cannot be asked otherwise.",
      "",
      "The correct option:",
      "- Paraphrase it. Do not copy a run of words from the passage into the correct option, so students cannot match words instead of understanding.",
      "",
      "Wrong options (distractors):",
      "- Each one should be a mistake a real student makes: a common misconception about the topic, a true detail from the passage that does not answer this stem, a reversed cause and effect, or a near-miss on a term.",
      "- Match the correct option in length, grammar and level of detail. The correct option must not be the longest or the most qualified.",
      "- No absolutes as giveaways (always, never, completely, only, all, none) unless the correct option uses the same kind of word.",
      "- No \"all of the above\" or \"none of the above\". No two options that mean the same thing.",
      "",
      "source_quote: copy the sentence (or the part of it) that settles the answer, exactly as written in the passage, including punctuation.",
      "explanation: one line on why the key is right and, briefly, what the most tempting wrong option gets wrong.",
    ].join("\n"),
  },
};

// Small seeded RNG so the same passage gets the same layout in the panel and the evals.
function rng(seedStr) {
  let h = 2166136261;
  for (const c of String(seedStr)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// Models put the key in position B far too often (v1: 49% B, 3% D). Instead of asking
// nicely, move each key to a position drawn from a shuffled A-B-C-D cycle.
export function balanceKeys(result, seed = "") {
  const qs = result?.questions;
  if (!Array.isArray(qs)) return result;
  const r = rng(seed);
  let cycle = [];
  return {
    ...result,
    questions: qs.map((q) => {
      if (!Array.isArray(q.options) || q.options.length !== 4 || !(q.correct_index in q.options)) return q;
      if (!cycle.length) cycle = [0, 1, 2, 3].sort(() => r() - 0.5);
      const target = cycle.pop();
      const key = q.options[q.correct_index];
      const rest = q.options.filter((_, i) => i !== q.correct_index);
      rest.splice(target, 0, key);
      return { ...q, options: rest, correct_index: target };
    }),
  };
}

export function postprocess(result, version, seed) {
  return PROMPTS[version]?.balanceKeys ? balanceKeys(result, seed) : result;
}

export function userMessage(passage, { count = 4, avoid = [] } = {}) {
  let msg = `Passage:\n"""\n${passage}\n"""\n\nWrite ${count} questions.`;
  if (avoid.length) {
    msg += `\n\nDo not repeat these existing questions:\n${avoid.map((s) => `- ${s}`).join("\n")}`;
  }
  return msg;
}

// Request body for POST /v1/messages. Same body whether the extension or Node sends it.
export function buildRequest(passage, version = "v2", opts = {}) {
  const p = PROMPTS[version] ?? PROMPTS.v1;
  const single = opts.single === true;
  return {
    model: opts.model ?? MODEL,
    max_tokens: 8000,
    system: p.system,
    messages: [{ role: "user", content: single
      ? userMessage(passage, { count: 1, avoid: opts.avoid ?? [] }) + "\nReturn one question."
      : userMessage(passage, opts) }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: single ? ONE_SCHEMA : SCHEMA } },
  };
}

// ---------- deterministic checks ----------

// Whitespace and quote-style normalisation only. Anything else counts as not verbatim.
export function norm(s) {
  return String(s)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function checkQuestion(q, passage) {
  const issues = [];
  const okShape =
    q && typeof q.stem === "string" && q.stem.trim() &&
    Array.isArray(q.options) && q.options.every((o) => typeof o === "string" && o.trim()) &&
    Number.isInteger(q.correct_index) &&
    typeof q.source_quote === "string";
  if (!okShape) return { ok: false, issues: ["schema"] };
  if (q.options.length !== 4) issues.push("not_four_options");
  if (q.correct_index < 0 || q.correct_index >= q.options.length) issues.push("key_out_of_range");
  const lowered = q.options.map((o) => norm(o).toLowerCase().replace(/[.\s]+$/, ""));
  if (new Set(lowered).size !== lowered.length) issues.push("duplicate_options");
  if (lowered.some((o) => /\b(all|none|both) of the above\b/.test(o))) issues.push("of_the_above");
  const quote = norm(q.source_quote);
  if (quote.length < 12 || !norm(passage).includes(quote)) issues.push("quote_not_verbatim");
  return { ok: issues.length === 0, issues };
}

// Longest-option cue: the key is strictly the longest option by a clear margin.
// Not a failure on its own; reported as a rate because test-wise students exploit it.
export function longestIsKey(q) {
  const lens = q.options.map((o) => o.length);
  const k = lens[q.correct_index];
  const others = lens.filter((_, i) => i !== q.correct_index);
  return k > Math.max(...others) * 1.25;
}

export function checkSet(result, passage) {
  const qs = result?.questions;
  if (!Array.isArray(qs)) return { ok: false, count: 0, perQuestion: [], issues: ["schema"] };
  const issues = [];
  if (qs.length < 3 || qs.length > 5) issues.push("count_out_of_range");
  const stems = qs.map((q) => norm(q.stem ?? "").toLowerCase());
  if (new Set(stems).size !== stems.length) issues.push("duplicate_stems");
  const perQuestion = qs.map((q) => checkQuestion(q, passage));
  return { ok: issues.length === 0 && perQuestion.every((r) => r.ok), count: qs.length, perQuestion, issues };
}

// ---------- exports ----------

const LETTERS = "ABCDEFGH";

export function toMarkdown(questions, meta = {}) {
  const lines = [`# Practice questions${meta.title ? `: ${meta.title}` : ""}`, ""];
  if (meta.url) lines.push(`Source: ${meta.url}`, "");
  questions.forEach((q, i) => {
    lines.push(`**${i + 1}. ${q.stem}**`, "");
    q.options.forEach((o, j) => lines.push(`${LETTERS[j]}. ${o}`));
    lines.push("", `Answer: ${LETTERS[q.correct_index]}. ${q.explanation}`, `> ${q.source_quote}`, "");
  });
  return lines.join("\n");
}

export function toCSV(questions) {
  const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [["question", "option_a", "option_b", "option_c", "option_d", "answer", "explanation", "source_quote"]];
  for (const q of questions) {
    rows.push([q.stem, ...[0, 1, 2, 3].map((i) => q.options[i] ?? ""), LETTERS[q.correct_index], q.explanation, q.source_quote]);
  }
  return rows.map((r) => r.map(esc).join(",")).join("\n") + "\n";
}

// QTI-lite: a plain JSON item list in the shape most LMS importers map from.
export function toQTILite(questions, meta = {}) {
  return {
    format: "qti-lite/1",
    title: meta.title ?? "Practice questions",
    source: meta.url ?? null,
    items: questions.map((q, i) => ({
      identifier: `item-${i + 1}`,
      type: "choice",
      prompt: q.stem,
      choices: q.options.map((o, j) => ({ identifier: LETTERS[j], text: o })),
      correct: LETTERS[q.correct_index],
      feedback: q.explanation,
      source_quote: q.source_quote,
    })),
  };
}
