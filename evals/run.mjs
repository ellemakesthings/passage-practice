// Eval runner: generate questions for every test passage with each prompt version,
// run the deterministic checks, then have a judge model answer each question
// blind from the passage. Results are cached per passage in evals/runs/<version>/.
//
//   node evals/run.mjs                 # all versions in extension/lib/core.js, all passages
//   node evals/run.mjs --versions v1 --limit 12
//   node evals/run.mjs --fresh         # ignore cached results
//
// Backend: the Anthropic SDK when ANTHROPIC_API_KEY is set, otherwise `claude -p`
// (Claude Code's print mode, which uses whatever login Claude Code has).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { PROMPTS, MODEL, buildRequest, checkSet, postprocess } from "../extension/lib/core.js";
import { trace } from "./tools/langfuse.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? dflt : args[i + 1];
};
const versions = (flag("versions") ?? Object.keys(PROMPTS).join(",")).split(",");
const limit = Number(flag("limit", "0")) || Infinity;
const fresh = args.includes("--fresh");
const concurrency = Number(flag("concurrency", "6"));
const JUDGE_MODEL = flag("judge-model", MODEL);

const LETTERS = "ABCD";

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    judgments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          index: { type: "integer" },
          judge_answer: { type: "string", description: "The letter you would pick, A to D, using only the passage." },
          answerable_from_passage: {
            type: "boolean",
            description: "True only if the passage alone settles the answer; outside knowledge not needed.",
          },
          distractor_plausibility: {
            type: "integer",
            description: "1 = wrong options are obviously wrong or silly. 3 = mixed. 5 = every wrong option would tempt a student who skimmed.",
          },
          note: { type: "string", description: "One short line on the biggest flaw, or empty." },
        },
        required: ["index", "judge_answer", "answerable_from_passage", "distractor_plausibility", "note"],
        additionalProperties: false,
      },
    },
  },
  required: ["judgments"],
  additionalProperties: false,
};

const JUDGE_SYSTEM =
  "You review practice questions written from a textbook passage. You are strict and literal. " +
  "For each question, answer it yourself using only the passage, then judge it. " +
  "The answer key is not shown to you; do not guess what the writer intended.";

function judgeMessage(passage, questions) {
  const qs = questions
    .map((q, i) => `${i}. ${q.stem}\n${q.options.map((o, j) => `   ${LETTERS[j]}. ${o}`).join("\n")}`)
    .join("\n\n");
  return `Passage:\n"""\n${passage}\n"""\n\nQuestions:\n\n${qs}\n\nJudge every question, using its number as index.`;
}

// ---------- backends ----------

let sdkClient = null;
async function callAPI(body) {
  if (!sdkClient) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    sdkClient = new Anthropic();
  }
  const res = await sdkClient.messages.create(body);
  if (res.stop_reason === "refusal") throw new Error("refusal");
  const text = res.content.find((b) => b.type === "text")?.text ?? "";
  return { data: JSON.parse(text), usage: res.usage, backend: "api" };
}

function callClaudeCLI(body) {
  const user = body.messages[0].content;
  const cli = process.env.CLAUDE_BIN ?? path.join(os.homedir(), ".local/bin/claude");
  const argv = [
    "-p", user,
    "--output-format", "json",
    "--json-schema", JSON.stringify(body.output_config.format.schema),
    "--model", body.model,
    "--effort", body.output_config.effort ?? "medium",
    "--system-prompt", body.system,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--settings", JSON.stringify({ disableAllHooks: true }),
    "--no-session-persistence",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(cli, argv, { stdio: ["ignore", "pipe", "pipe"], cwd: os.tmpdir() });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      try {
        const j = JSON.parse(out);
        if (j.is_error || !j.structured_output) throw new Error(j.result || "no structured_output");
        resolve({ data: j.structured_output, usage: j.usage, cost_usd: j.total_cost_usd, backend: "claude-cli" });
      } catch (e) {
        reject(new Error(`claude -p exit ${code}: ${e.message} ${err.slice(0, 300)}`));
      }
    });
  });
}

const call = process.env.ANTHROPIC_API_KEY ? callAPI : callClaudeCLI;

async function withRetry(fn, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); }
  }
  throw last;
}

// ---------- one passage, one version ----------

async function runOne(p, version) {
  const dir = path.join(here, "runs", version);
  const file = path.join(dir, `${p.id}.json`);
  if (!fresh && existsSync(file)) return JSON.parse(await readFile(file, "utf8"));
  await mkdir(dir, { recursive: true });

  const t0 = Date.now();
  const genBody = buildRequest(p.text, version);
  const gen = await withRetry(() => call(genBody));
  gen.data = postprocess(gen.data, version, p.id);
  const genMs = Date.now() - t0;
  const checks = checkSet(gen.data, p.text);

  let judge = null;
  const qs = Array.isArray(gen.data?.questions) ? gen.data.questions : [];
  const judgeable = qs.filter((q) => Array.isArray(q.options) && q.options.length === 4);
  if (judgeable.length) {
    const jBody = {
      model: JUDGE_MODEL,
      max_tokens: 8000,
      system: JUDGE_SYSTEM,
      messages: [{ role: "user", content: judgeMessage(p.text, judgeable) }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: JUDGE_SCHEMA } },
    };
    const j = await withRetry(() => call(jBody));
    judge = judgeable.map((q, i) => {
      const jj = j.data.judgments.find((x) => x.index === i) ?? {};
      return {
        stem: q.stem,
        key: LETTERS[q.correct_index],
        judge_answer: (jj.judge_answer ?? "").trim().toUpperCase().slice(0, 1),
        key_agrees: (jj.judge_answer ?? "").trim().toUpperCase().startsWith(LETTERS[q.correct_index]),
        answerable_from_passage: !!jj.answerable_from_passage,
        distractor_plausibility: jj.distractor_plausibility ?? null,
        note: jj.note ?? "",
      };
    });
  }

  const record = {
    id: p.id, subject: p.subject, version, model: genBody.model, backend: gen.backend,
    gen_ms: genMs, gen_cost_usd: gen.cost_usd ?? null,
    output: gen.data, checks, judge,
  };
  await writeFile(file, JSON.stringify(record, null, 2) + "\n");
  await trace({
    name: `generate:${version}`,
    input: { passage_id: p.id, request: genBody },
    output: gen.data,
    model: genBody.model,
    usage: gen.usage,
    metadata: { checks_ok: checks.ok, issues: checks.perQuestion.flatMap((r) => r.issues), judge },
    tags: ["eval", version, p.subject],
  });
  return record;
}

// ---------- main ----------

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i]); } catch (e) { out[i] = { error: String(e.message ?? e), item: items[i] }; }
    }
  }));
  return out;
}

const passages = JSON.parse(await readFile(path.join(here, "passages.json"), "utf8")).slice(0, limit);
const jobs = versions.flatMap((v) => passages.map((p) => ({ p, v })));
console.error(`${jobs.length} jobs (${versions.join(", ")} × ${passages.length} passages) via ${process.env.ANTHROPIC_API_KEY ? "Anthropic API" : "claude -p"}`);
let done = 0;
const results = await pool(jobs, concurrency, async ({ p, v }) => {
  const r = await runOne(p, v);
  done++;
  const bad = r.checks.ok ? "ok" : r.checks.perQuestion.flatMap((x) => x.issues).concat(r.checks.issues).join(",");
  console.error(`[${done}/${jobs.length}] ${v} ${p.id}: ${bad}`);
  return r;
});
const errors = results.filter((r) => r?.error);
if (errors.length) {
  console.error(`${errors.length} jobs failed:`);
  for (const e of errors) console.error(`  ${e.item.v} ${e.item.p.id}: ${e.error}`);
}
console.error("done. build the report with: node evals/report.mjs");
