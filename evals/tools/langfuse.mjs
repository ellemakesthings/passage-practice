// Minimal Langfuse tracing over its public ingestion API, no SDK.
// Does nothing unless LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are set.
// LANGFUSE_HOST defaults to https://cloud.langfuse.com.
import { randomUUID } from "node:crypto";

const pk = process.env.LANGFUSE_PUBLIC_KEY;
const sk = process.env.LANGFUSE_SECRET_KEY;
const host = (process.env.LANGFUSE_HOST ?? "https://cloud.langfuse.com").replace(/\/$/, "");
export const enabled = Boolean(pk && sk);

export async function trace({ name, input, output, model, usage, metadata, tags }) {
  if (!enabled) return null;
  const now = new Date().toISOString();
  const traceId = randomUUID();
  const batch = [
    { id: randomUUID(), type: "trace-create", timestamp: now,
      body: { id: traceId, name, input, output, metadata, tags } },
    { id: randomUUID(), type: "generation-create", timestamp: now,
      body: { id: randomUUID(), traceId, name, model, input, output, startTime: now, endTime: now,
        usage: usage ? { input: usage.input_tokens, output: usage.output_tokens, unit: "TOKENS" } : undefined } },
  ];
  try {
    const res = await fetch(`${host}/api/public/ingestion`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Basic " + Buffer.from(`${pk}:${sk}`).toString("base64"),
      },
      body: JSON.stringify({ batch }),
    });
    if (!res.ok && res.status !== 207) console.error(`langfuse: HTTP ${res.status}`);
  } catch (e) {
    console.error(`langfuse: ${e.message}`);
  }
  return traceId;
}
