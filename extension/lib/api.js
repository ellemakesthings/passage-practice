// The one network call: POST /v1/messages straight from the browser with the user's own key.
// The extension has no build step, so this uses fetch rather than the bundled SDK.
import { buildRequest, postprocess } from "./core.js";

export const SETTINGS_DEFAULTS = { apiKey: "", model: "claude-sonnet-5-5", count: 4, version: "v2" };

export async function getSettings() {
  const s = await chrome.storage.local.get(SETTINGS_DEFAULTS);
  return { ...SETTINGS_DEFAULTS, ...s };
}

export class APIError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export async function callClaude(body, apiKey) {
  if (!apiKey) throw new APIError("Add your Claude API key in Settings first.", 0);
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new APIError("Could not reach the Claude API. Check your connection.", 0);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message ?? `HTTP ${res.status}`;
    const hint = res.status === 401 ? " Check the key in Settings." : res.status === 429 ? " Rate limited, try again in a moment." : "";
    throw new APIError(msg + hint, res.status);
  }
  if (json.stop_reason === "refusal") throw new APIError("Claude declined this passage.", 200);
  if (json.stop_reason === "max_tokens") throw new APIError("The answer was cut off. Try a shorter passage.", 200);
  const text = json.content?.find((b) => b.type === "text")?.text;
  try {
    return JSON.parse(text);
  } catch {
    throw new APIError("Got a reply that was not valid JSON.", 200);
  }
}

export async function generateSet(passage, settings) {
  const body = buildRequest(passage, settings.version, { model: settings.model, count: settings.count });
  const out = await callClaude(body, settings.apiKey);
  return postprocess(out, settings.version, passage.slice(0, 200));
}

export async function generateOne(passage, settings, avoidStems) {
  const body = buildRequest(passage, settings.version, { model: settings.model, single: true, avoid: avoidStems });
  const out = await callClaude(body, settings.apiKey);
  const wrapped = postprocess({ questions: [out.question] }, settings.version, passage.slice(0, 200) + avoidStems.length);
  return wrapped.questions[0];
}
