import { SETTINGS_DEFAULTS, getSettings, callClaude } from "./lib/api.js";

const form = document.getElementById("form");
const msg = document.getElementById("msg");
const s = await getSettings();
for (const k of Object.keys(SETTINGS_DEFAULTS)) form[k].value = s[k];

function read() {
  return { apiKey: form.apiKey.value.trim(), model: form.model.value, count: Number(form.count.value), version: form.version.value };
}

form.onsubmit = async (e) => {
  e.preventDefault();
  await chrome.storage.local.set(read());
  msg.textContent = "Saved.";
};

document.getElementById("test").onclick = async () => {
  const v = read();
  msg.textContent = "Testing…";
  try {
    await callClaude({
      model: v.model, max_tokens: 64,
      messages: [{ role: "user", content: "Reply with the word ok." }],
      output_config: { effort: "low" },
    }, v.apiKey);
    msg.textContent = "Key works.";
  } catch (err) {
    msg.textContent = err.message;
  }
};
