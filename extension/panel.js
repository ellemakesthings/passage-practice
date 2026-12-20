import { checkQuestion, longestIsKey, toMarkdown, toCSV, toQTILite } from "./lib/core.js";
import { getSettings, generateSet, generateOne } from "./lib/api.js";

const $ = (s) => document.querySelector(s);
const LETTERS = "ABCD";
const ISSUE_TEXT = {
  quote_not_verbatim: "Quote not found in passage",
  duplicate_options: "Duplicate options",
  of_the_above: "Uses \"of the above\"",
  not_four_options: "Not four options",
  key_out_of_range: "No valid answer key",
  schema: "Malformed",
};

// state = { passage, title, url, questions: [{...q, approved, edited}] }
let state = null;
let busy = false;

async function save() {
  await chrome.storage.session.set({ current: state });
}

function setStatus(text, kind = "") {
  const el = $("#status");
  el.hidden = !text;
  el.textContent = text ?? "";
  el.className = `status ${kind}`;
}

function flagsFor(q) {
  const out = [];
  const chk = checkQuestion(q, state.passage);
  for (const i of chk.issues) out.push({ text: ISSUE_TEXT[i] ?? i, warn: true });
  if (!chk.issues.includes("quote_not_verbatim")) out.push({ text: "Quote found in passage" });
  if (q.options?.length === 4 && longestIsKey(q)) out.push({ text: "Key is the longest option", warn: true });
  if (q.edited) out.push({ text: "Edited" });
  return out;
}

function render() {
  const has = !!state?.passage;
  $("#empty").hidden = has;
  $("#source").hidden = !has;
  $("#bar").hidden = !state?.questions?.length;
  if (!has) { $("#questions").replaceChildren(); return; }

  $("#passage").textContent = state.passage;
  $("#source-title").textContent = state.title ? `· ${state.title}` : "";

  const list = $("#questions");
  list.replaceChildren(...state.questions.map((q, i) => renderQuestion(q, i)));

  const n = state.questions.filter((q) => q.approved).length;
  $("#tally").innerHTML = `<b>${n}</b> of ${state.questions.length} approved`;
  for (const id of ["#copy-md", "#dl-csv", "#dl-json"]) $(id).disabled = n === 0;
}

function renderQuestion(q, i) {
  const li = $("#q-tpl").content.firstElementChild.cloneNode(true);
  li.classList.toggle("approved", !!q.approved);
  li.classList.toggle("busy", !!q._busy);
  li.querySelector(".num").textContent = `Question ${i + 1}`;
  li.querySelector(".flags").replaceChildren(...flagsFor(q).map((f) => {
    const s = document.createElement("span");
    s.className = `flag${f.warn ? " warn" : ""}`;
    s.textContent = f.text;
    return s;
  }));
  li.querySelector(".stem").textContent = q.stem;
  li.querySelector(".opts").replaceChildren(...q.options.map((o, j) => {
    const el = document.createElement("li");
    el.textContent = o;
    if (j === q.correct_index) el.className = "key";
    return el;
  }));
  li.querySelector(".expl").textContent = `${LETTERS[q.correct_index] ?? "?"}. ${q.explanation}`;
  li.querySelector(".quote").textContent = q.source_quote;

  const approve = li.querySelector(".approve");
  approve.textContent = q.approved ? "Approved" : "Approve";
  approve.onclick = () => { q.approved = !q.approved; save(); render(); };
  li.querySelector(".do-edit").onclick = () => openEditor(li, q);
  li.querySelector(".regen").onclick = () => regenerate(i);
  li.querySelector(".remove").onclick = () => { state.questions.splice(i, 1); save(); render(); };
  return li;
}

function openEditor(li, q) {
  const form = li.querySelector(".edit");
  li.querySelector(".view").hidden = true;
  li.querySelector(".actions").hidden = true;
  form.hidden = false;
  form.stem.value = q.stem;
  form.explanation.value = q.explanation;
  const fs = form.querySelector(".edit-opts");
  fs.querySelectorAll(".opt-row").forEach((r) => r.remove());
  q.options.forEach((o, j) => {
    const row = document.createElement("div");
    row.className = "opt-row";
    row.innerHTML = `<input type="radio" name="key" value="${j}" aria-label="Correct answer ${LETTERS[j]}"><input type="text" name="opt${j}">`;
    row.querySelector('[type="radio"]').checked = j === q.correct_index;
    row.querySelector('[type="text"]').value = o;
    fs.append(row);
  });
  form.querySelector(".cancel").onclick = () => render();
  form.onsubmit = (e) => {
    e.preventDefault();
    q.stem = form.stem.value.trim();
    q.explanation = form.explanation.value.trim();
    q.options = q.options.map((_, j) => form[`opt${j}`].value.trim());
    q.correct_index = Number(form.querySelector('[name="key"]:checked')?.value ?? q.correct_index);
    q.edited = true;
    save();
    render();
  };
  form.stem.focus();
}

async function generate(pending) {
  if (busy) return;
  busy = true;
  state = { passage: pending.text.trim(), title: pending.title, url: pending.url, questions: [] };
  render();
  setStatus("Writing questions…", "busy");
  try {
    const settings = await getSettings();
    const out = await generateSet(state.passage, settings);
    state.questions = (out.questions ?? []).map((q) => ({ ...q, approved: false }));
    setStatus("");
  } catch (e) {
    setStatus(e.message, "error");
  } finally {
    busy = false;
    await save();
    render();
  }
}

async function regenerate(i) {
  const q = state.questions[i];
  q._busy = true;
  render();
  try {
    const settings = await getSettings();
    const fresh = await generateOne(state.passage, settings, state.questions.map((x) => x.stem));
    state.questions[i] = { ...fresh, approved: false };
    setStatus("");
  } catch (e) {
    delete q._busy;
    setStatus(e.message, "error");
  }
  await save();
  render();
}

// ---------- exports ----------

const approved = () => state.questions.filter((q) => q.approved);
const meta = () => ({ title: state.title, url: state.url });
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#copy-md").onclick = async () => {
  await navigator.clipboard.writeText(toMarkdown(approved(), meta()));
  setStatus(`Copied ${approved().length} questions as Markdown.`);
};
$("#dl-csv").onclick = () => download("practice-questions.csv", toCSV(approved()), "text/csv");
$("#dl-json").onclick = () => download("practice-questions.json", JSON.stringify(toQTILite(approved(), meta()), null, 2), "application/json");
$("#toggle-passage").onclick = (e) => {
  const open = $("#passage").classList.toggle("open");
  e.target.textContent = open ? "Show less" : "Show all";
};

// ---------- wiring ----------

async function takePending() {
  const { pending } = await chrome.storage.session.get("pending");
  if (pending) {
    await chrome.storage.session.remove("pending");
    generate(pending);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.pending?.newValue) takePending();
});

const { current } = await chrome.storage.session.get("current");
if (current) {
  state = current;
  for (const q of state.questions ?? []) delete q._busy;
}
render();
takePending();
