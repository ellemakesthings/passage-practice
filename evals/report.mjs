// Builds evals/report.md and evals/report.html from the cached runs in evals/runs/.
// Only passages that every version has results for are compared, so the numbers line up.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PROMPTS, longestIsKey } from "../extension/lib/core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const runsDir = path.join(here, "runs");
const versions = Object.keys(PROMPTS).filter((v) => existsSync(path.join(runsDir, v)));

const load = async (v) => {
  const files = (await readdir(path.join(runsDir, v))).filter((f) => f.endsWith(".json"));
  const recs = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(runsDir, v, f), "utf8"))));
  return Object.fromEntries(recs.map((r) => [r.id, r]));
};
const data = Object.fromEntries(await Promise.all(versions.map(async (v) => [v, await load(v)])));
const ids = Object.keys(data[versions[0]] ?? {}).filter((id) => versions.every((v) => data[v][id])).sort();

const ABSOLUTE = /\b(always|never|completely|only|all|none|entirely|every)\b/i;
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) ?? []);
// Correct option mostly made of the quote's own words (60%+ of its 4+ letter words).
function lifted(q) {
  const k = words(q.options?.[q.correct_index] ?? "");
  const src = words(q.source_quote ?? "");
  if (!k.size) return false;
  return [...k].filter((w) => src.has(w)).length / k.size > 0.6;
}
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "n/a");
const ISSUE_LABELS = {
  quote_not_verbatim: "Quote not verbatim in passage",
  duplicate_options: "Duplicate options",
  of_the_above: "Uses all/none of the above",
  not_four_options: "Not exactly four options",
  key_out_of_range: "Answer key out of range",
  schema: "Schema invalid",
};

function metrics(v) {
  const recs = ids.map((id) => data[v][id]);
  const qs = recs.flatMap((r) => (r.output?.questions ?? []).map((q, i) => ({ q, r, chk: r.checks.perQuestion[i], j: r.judge?.[i] })));
  const judged = qs.filter((x) => x.j);
  const issueCounts = {};
  for (const x of qs) for (const iss of x.chk?.issues ?? []) issueCounts[iss] = (issueCounts[iss] ?? 0) + 1;
  const keyPos = [0, 0, 0, 0];
  for (const x of qs) if (x.q.correct_index >= 0 && x.q.correct_index < 4) keyPos[x.q.correct_index]++;
  const plaus = judged.map((x) => x.j.distractor_plausibility).filter((n) => typeof n === "number");
  const fullyGood = qs.filter((x) => x.chk?.ok && x.j?.key_agrees && x.j?.answerable_from_passage);
  // Stricter bar: correct and settled, AND the wrong options do their job.
  const ready = fullyGood.filter((x) => (x.j.distractor_plausibility ?? 0) >= 3 && !longestIsKey(x.q));
  return {
    v, passages: recs.length, questions: qs.length,
    setsPassing: recs.filter((r) => r.checks.ok).length,
    quoteOk: qs.filter((x) => !(x.chk?.issues ?? []).includes("quote_not_verbatim")).length,
    keyAgrees: judged.filter((x) => x.j.key_agrees).length,
    answerable: judged.filter((x) => x.j.answerable_from_passage).length,
    judged: judged.length,
    plausMean: plaus.length ? plaus.reduce((a, b) => a + b, 0) / plaus.length : null,
    plausLow: plaus.filter((n) => n <= 2).length,
    absolutes: qs.filter((x) => Array.isArray(x.q.options) && x.q.options.some((o, i) => i !== x.q.correct_index && ABSOLUTE.test(o)) && !ABSOLUTE.test(x.q.options[x.q.correct_index] ?? "")).length,
    mentionsPassage: qs.filter((x) => /\b(the passage|the author|the text)\b/i.test(x.q.stem)).length,
    lifted: qs.filter((x) => lifted(x.q)).length,
    longest: qs.filter((x) => Array.isArray(x.q.options) && x.q.options.length === 4 && longestIsKey(x.q)).length,
    keyPos, issueCounts, fullyGood: fullyGood.length, ready: ready.length,
    meanSec: recs.reduce((a, r) => a + (r.gen_ms ?? 0), 0) / recs.length / 1000,
    failures: qs.filter((x) => !(x.chk?.ok && x.j?.key_agrees && x.j?.answerable_from_passage)),
  };
}

const M = versions.map(metrics);
const rows = [
  ["Passages", (m) => m.passages],
  ["Questions written", (m) => m.questions],
  ["Ready to hand out⁰", (m) => `${m.ready} / ${m.questions} (${pct(m.ready, m.questions)})`],
  ["Correct and settled by the passage¹", (m) => `${m.fullyGood} / ${m.questions} (${pct(m.fullyGood, m.questions)})`],
  ["Sets passing all format checks", (m) => `${m.setsPassing} / ${m.passages}`],
  ["Quote found verbatim in passage", (m) => `${m.quoteOk} / ${m.questions} (${pct(m.quoteOk, m.questions)})`],
  ["Judge's blind answer matches key", (m) => `${m.keyAgrees} / ${m.judged} (${pct(m.keyAgrees, m.judged)})`],
  ["Answerable from passage alone", (m) => `${m.answerable} / ${m.judged} (${pct(m.answerable, m.judged)})`],
  ["Distractor plausibility, mean of 1 to 5", (m) => (m.plausMean ?? 0).toFixed(2)],
  ["Questions with weak distractors (1 or 2)", (m) => `${m.plausLow} / ${m.judged} (${pct(m.plausLow, m.judged)})`],
  ["Key is the clearly longest option²", (m) => `${m.longest} / ${m.questions} (${pct(m.longest, m.questions)})`],
  ["Wrong options with absolutes the key lacks³", (m) => `${m.absolutes} / ${m.questions} (${pct(m.absolutes, m.questions)})`],
  ["Key mostly copied from the quote's words⁴", (m) => `${m.lifted} / ${m.questions} (${pct(m.lifted, m.questions)})`],
  ["Stem leans on \"the passage\"", (m) => `${m.mentionsPassage} / ${m.questions} (${pct(m.mentionsPassage, m.questions)})`],
  ["Key position A / B / C / D", (m) => m.keyPos.join(" / ")],
  ["Mean generation time", (m) => `${m.meanSec.toFixed(1)} s`],
];
const issueKeys = [...new Set(M.flatMap((m) => Object.keys(m.issueCounts)))];
const backend = data[versions[0]][ids[0]]?.backend ?? "?";
const model = data[versions[0]][ids[0]]?.model ?? "?";

// ---------- markdown ----------
let md = `# Eval report\n\n`;
md += `${ids.length} OpenStax passages across ${new Set(ids.map((id) => data[versions[0]][id].subject)).size} subjects, ${versions.join(" vs ")}. `;
md += `Generator and judge: \`${model}\` via ${backend === "api" ? "the Anthropic API" : "`claude -p`"}. One run per passage per version, so small differences are noise.\n\n`;
md += `| Metric | ${versions.map((v) => PROMPTS[v].label).join(" | ")} |\n|---|${versions.map(() => "---").join("|")}|\n`;
for (const [label, f] of rows) md += `| ${label} | ${M.map(f).join(" | ")} |\n`;
md += `\n⁰ Correct and settled (¹), distractor plausibility 3 or higher, and the key is not the giveaway longest option.\n`;
md += `¹ Passes every format check, the judge's blind answer matches the key, and the judge says the passage alone settles it.\n`;
md += `² The key is more than 25% longer than every other option. Test-wise students pick the longest answer.\n`;
md += `³ A wrong option says always/never/only/completely/etc. and the key does not: a giveaway.\n`;
md += `⁴ Over 60% of the key's words (4+ letters) appear in the source sentence, so students can match words instead of understanding.\n\n`;
if (issueKeys.length) {
  md += `## Format failures by type (questions)\n\n| Check | ${versions.join(" | ")} |\n|---|${versions.map(() => "---").join("|")}|\n`;
  for (const k of issueKeys) md += `| ${ISSUE_LABELS[k] ?? k} | ${M.map((m) => m.issueCounts[k] ?? 0).join(" | ")} |\n`;
  md += "\n";
}
for (const m of M) {
  md += `## ${PROMPTS[m.v].label}: questions that failed something (${m.failures.length})\n\n`;
  for (const x of m.failures.slice(0, 12)) {
    const why = [...(x.chk?.issues ?? []).map((i) => ISSUE_LABELS[i] ?? i)];
    if (x.j && !x.j.key_agrees) why.push(`judge picked ${x.j.judge_answer}, key is ${x.j.key}`);
    if (x.j && !x.j.answerable_from_passage) why.push("needs outside knowledge");
    md += `- **${x.r.id}**: ${x.q.stem}\n  - ${why.join("; ")}${x.j?.note ? `. Judge: "${x.j.note}"` : ""}\n`;
  }
  if (m.failures.length > 12) md += `- …and ${m.failures.length - 12} more in \`evals/runs/${m.v}/\`\n`;
  md += "\n";
}
await writeFile(path.join(here, "report.md"), md);

// ---------- html ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mdTable = (head, body) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const bars = M.map((m) => {
  const share = m.questions ? m.ready / m.questions : 0;
  return `<div class="bar"><span class="lbl">${esc(PROMPTS[m.v].label)}</span><span class="track"><span class="fill" style="width:${(share * 100).toFixed(1)}%"></span></span><span class="val">${pct(m.ready, m.questions)}</span></div>`;
}).join("");
const failBlocks = M.map((m) => `<section><h2>${esc(PROMPTS[m.v].label)}: ${m.failures.length} questions failed something</h2><ul>${m.failures.slice(0, 12).map((x) => {
  const why = [...(x.chk?.issues ?? []).map((i) => ISSUE_LABELS[i] ?? i)];
  if (x.j && !x.j.key_agrees) why.push(`judge picked ${x.j.judge_answer}, key is ${x.j.key}`);
  if (x.j && !x.j.answerable_from_passage) why.push("needs outside knowledge");
  return `<li><b>${esc(x.r.id)}</b> ${esc(x.q.stem)}<br><small>${esc(why.join("; "))}${x.j?.note ? ` · judge: ${esc(x.j.note)}` : ""}</small></li>`;
}).join("")}</ul></section>`).join("");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Passage → Practice · eval report</title>
<style>
:root{--ink:#1d1f1c;--mute:#6b6f68;--line:#e3e3dd;--bg:#f7f7f3;--ok:#0e7a4f}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif}
main{max-width:920px;margin:0 auto;padding:48px 24px 80px}h1{font-size:28px;margin:0 0 4px;letter-spacing:-.01em}p.lede{color:var(--mute);margin:0 0 28px}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid var(--line);margin:8px 0 8px}th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mute);font-weight:600}td:not(:first-child){font-variant-numeric:tabular-nums}
.bar{display:grid;grid-template-columns:150px 1fr 52px;gap:12px;align-items:center;margin:6px 0}.track{height:14px;background:#fff;border:1px solid var(--line);border-radius:7px;overflow:hidden}.fill{display:block;height:100%;background:var(--ok)}.val{font-variant-numeric:tabular-nums;font-weight:600}.lbl{color:var(--mute);font-size:13px}
h2{font-size:17px;margin:36px 0 8px}ul{padding-left:18px}li{margin:0 0 10px}small{color:var(--mute)}.foot{color:var(--mute);font-size:13px}
</style></head><body><main>
<h1>Passage → Practice · eval report</h1>
<p class="lede">${ids.length} OpenStax passages, ${M[0]?.questions ?? 0}+ questions per version. Generator and judge: ${esc(model)} via ${backend === "api" ? "the Anthropic API" : "claude -p"}. One run each, so treat small gaps as noise.</p>
<h2>Ready to hand out</h2>${bars}
${mdTable(["Metric", ...versions.map((v) => PROMPTS[v].label)], rows.map(([l, f]) => [l, ...M.map(f)]))}
<p class="foot">Ready to hand out = correct and settled, distractor plausibility 3+, key not the giveaway longest option. Correct and settled = every format check, the judge's blind answer matches the key, and the passage alone settles it. Longest option = key more than 25% longer than every other option.</p>
${issueKeys.length ? `<h2>Format failures by type</h2>${mdTable(["Check", ...versions], issueKeys.map((k) => [ISSUE_LABELS[k] ?? k, ...M.map((m) => m.issueCounts[k] ?? 0)]))}` : ""}
${failBlocks}
</main></body></html>`;
await writeFile(path.join(here, "report.html"), html);
console.error(`wrote report.md + report.html (${ids.length} passages, versions ${versions.join(", ")})`);
for (const m of M) console.error(`${m.v}: ready ${m.ready}; ${m.fullyGood}/${m.questions} pass everything; quote ${m.quoteOk}; key ${m.keyAgrees}/${m.judged}; answerable ${m.answerable}; plaus ${m.plausMean?.toFixed(2)}; longest ${m.longest}; pos ${m.keyPos}`);
