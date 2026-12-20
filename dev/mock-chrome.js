// Dev only: a fake chrome.* API so panel.html and options.html render in a normal tab.
// Loaded by dev/serve.mjs. URL params:
//   ?sample=<passage id>   load a saved v2 eval result (default psychology-2)
//   ?approve=0,2           mark those questions approved
//   ?state=empty           show the empty state
(function () {
  const params = new URLSearchParams(location.search);
  const syncJSON = (url) => { const x = new XMLHttpRequest(); x.open("GET", url, false); x.send(); return x.status === 200 ? JSON.parse(x.responseText) : null; };
  const session = {}, local = { apiKey: "sk-ant-demo-not-a-real-key", model: "claude-sonnet-5-5", count: 4, version: "v2" };
  if (params.get("state") !== "empty") {
    const id = params.get("sample") ?? "psychology-2";
    const run = syncJSON(`/evals/runs/${params.get("version") ?? "v2"}/${id}.json`);
    const p = syncJSON("/evals/passages.json").find((x) => x.id === id);
    const approve = (params.get("approve") ?? "").split(",").filter(Boolean).map(Number);
    session.current = {
      passage: p.text, title: `${p.book} · ${p.section}`, url: p.book_url,
      questions: run.output.questions.map((q, i) => ({ ...q, approved: approve.includes(i) })),
    };
  }
  const area = (store) => ({
    async get(keys) {
      if (keys == null) return { ...store };
      if (typeof keys === "string") return keys in store ? { [keys]: store[keys] } : {};
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]]));
      return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in store ? store[k] : d]));
    },
    async set(obj) { Object.assign(store, obj); },
    async remove(k) { delete store[k]; },
  });
  window.chrome = {
    storage: { local: area(local), session: area(session), onChanged: { addListener() {} } },
    runtime: { id: "dev" },
  };
})();
