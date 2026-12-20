# Install and run

## The extension (Chrome 116 or newer)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension/` folder of this repo.
4. Click the extension's icon (a green P) to open the side panel, then **Settings**. Paste a Claude API key and click **Save**, then **Test key**.
   - Get a key at platform.claude.com (API keys). Usage is billed to that Console account.
   - The key is stored only in this browser's `chrome.storage.local`. Requests go straight from the extension to `api.anthropic.com` with the `anthropic-dangerous-direct-browser-access` header. Fine for your own key on your own machine; a shared deployment should put a small server in between so the key never sits in the browser.
5. Select a paragraph on any page, right-click, **Make practice questions**.

If the menu item does not appear, reload the extension on `chrome://extensions` once (the menu is created on install).

## The evals (Node 22+)

```sh
npm install                 # only needed for the Anthropic API path
npm test                    # unit tests for the checks and exporters
node evals/run.mjs          # every version x every passage (cached in evals/runs/)
node evals/report.mjs       # writes evals/report.md and evals/report.html
```

Useful flags for `run.mjs`: `--versions v2`, `--limit 10`, `--concurrency 4`, `--fresh` (ignore the cache), `--judge-model <id>`.

**Which backend runs.** If `ANTHROPIC_API_KEY` is set, the runner uses the Anthropic SDK. Otherwise it shells out to `claude -p` (Claude Code's print mode) with the same system prompt, schema, model and effort, so it runs on whatever login Claude Code has. It starts `claude` with `--setting-sources ""`, hooks disabled, no tools and no MCP servers, so your own Claude Code settings do not leak into the eval. Set `CLAUDE_BIN` if `claude` is not at `~/.local/bin/claude`.

**Langfuse.** Set `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` (and `LANGFUSE_HOST` for self-hosted; default is Langfuse Cloud) to log every generation.

## Preview the panel without loading the extension

```sh
node dev/serve.mjs
# http://localhost:5178/extension/panel.html?sample=psychology-2&approve=0,2
# http://localhost:5178/extension/panel.html?state=empty
# http://localhost:5178/extension/options.html
# http://localhost:5178/dev/showcase.html   (the README screenshot layout)
```

The server injects `dev/mock-chrome.js`, which fakes `chrome.storage` and loads a saved eval result. Nothing calls the API in preview.
