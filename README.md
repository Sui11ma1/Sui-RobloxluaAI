# Sui lua AI

**Sui lua AI** — the AI that writes Roblox Luau scripts.

An open-source AI built from the source that lives in [`OpenCode/`](OpenCode/) (the `sui best ai.zip`
you gave it). The AI content itself lives in [`SUI_LUA_AI.lua`](SUI_LUA_AI.lua): a knowledge base, a
set of code recipes, a prompt builder, a generate pipeline and an emit step, all in one readable
Roblox Luau script that runs in an executor.

It writes Roblox Lua scripts. It can write an aimbot, silent aim, triggerbot, ESP, menu, movement,
effects, remotes, save/load and input modules. The executor side stays a plain script, and the AI
content carries no restriction beyond the code it writes.

## Stack

- AI content: `SUI_LUA_AI.lua` (Roblox Luau, executor ready, `SUI.Ai(task)`)
- Interface: the OpenCode UI source in `OpenCode/`, the chat UI in `site/chat/`
- Chat GUI: assistant messages render markdown (via `marked`) with lua code blocks, language label and
  copy button - the same message experience as `mckaywrigley/chatbot-ui` (react-markdown +
  react-syntax-highlighter equivalent)
- Site: GitHub Pages via `.github/workflows/pages.yml`

## Response performance

- LLM now streams tokens (SSE) instead of one-shot completion -> lower perceived latency, real token
  throughput.
- Server logs: `[SUI_AI] llm stream done chars=... ttfb_ms=... total_ms=...`.
- Client measures: TTFB (time to first delta) and tok/s (chars per second) and shows it in the chat
  status line (`LLM <model>  TTFB <ms>  ·  <tok/s>`).

## Performance

- the chat UI is vanilla JS / CSS, no framework, no heavy bundle, code blocks rendered lazily
- messages persist to `localStorage`, capped at 50 conversations
- streaming writes text only (`textContent`) and re-renders once at the end
- code blocks render on final content, not per frame
- static assets, no runtime image/font cost beyond system fonts
- response cache: LRU (100 entries) keyed by prompt, cache hit answers instantly with no stream delay

## LLM

`api/generate.js` is the LLM backend. `POST /api/generate` with `{ task, history, model }` calls an
OpenAI compatible chat completions endpoint with `stream: true` and answers
`text/event-stream` with delta tokens. Env vars: `OPENAI_API_KEY`, `OPENAI_BASE_URL` (default
`https://api.openai.com/v1`). Without the env vars the API
answers `{ ok: false, error: "no_api_key", text: "SUI_AI_LLM_UNAVAILABLE" }`; the site then falls
back to the local recipe generator already built in.

The chat client reads the SSE stream and writes deltas into the assistant bubble; the local recipe
path still streams from cache / recipes when no LLM is configured.

## Models

The chat has two models, selectable in the composer (`Sui AI 1.1` / `Sui lua AI 1.2`):

- `Sui AI 1.1` - the fast one. `FAST_MODEL` (env, default `gpt-4o-mini`), max_tokens 900, temperature 0.35. Built for quick, snappy answers.
- `Sui lua AI 1.2` - the quality / performance focused one. `QUALITY_MODEL` (env, default `gpt-4o`), max_tokens 2600, temperature 0.2. Built for deeper, performance-aware scripts.

The chat sends the selected model name with the request; the backend resolves it from
`MODEL_REGISTRY` and tunes max_tokens / temperature per model. Swap the env vars (`FAST_MODEL`, 
`QUALITY_MODEL`) to point each Sui model at your own serious backend model.

## Run

```lua
loadstring(readfile("Sui lua AI/SUI_LUA_AI.lua"))()
```

```lua
local out = SUI.Ai("write me a silent aim module that redirects shots")
print(out.code)
print("valid:", out.valid, out.validateError)
```

## Site

The GitHub Pages site lives in [`site/`](site/). It serves the AI front-end: a page that runs the
AI content (recipes) in the browser and prints Roblox Lua executor scripts, plus the ChatGPT /
Gemini style chat in [`site/chat/`](site/chat/). The deploy lives in
[`.github/workflows/pages.yml`](.github/workflows/pages.yml). Push to `main` and GitHub Pages builds
and publishes the Sui lua AI site.

## Deploy

The site deploy lives in [`.github/workflows/pages.yml`](.github/workflows/pages.yml). Push to
`main` and GitHub Pages builds and publishes the Sui lua AI site.

The static front-end in `site/` deploys to GitHub Pages. The LLM backend in `api/` is a Cloudflare
Worker (or Vercel / Render style serverless). GitHub Pages cannot run it. On the published Pages
site the chat calls `/api/generate` and silently falls back to the local recipe generator when the
endpoint is missing, so the public site works without a backend key.

## Deploy - LLM backend (Cloudflare)

`api/generate.js` is now a Cloudflare Worker (Workers style: `export default { fetch }`).

1. Install wrangler: `npm install -g wrangler` (or `npx wrangler`).
2. `wrangler login`.
3. Set the secret: `wrangler secret put OPENAI_API_KEY` (paste the real key).
4. Deploy: `wrangler deploy` (config in `wrangler.toml`, vars: `OPENAI_BASE_URL`, `FAST_MODEL`, `QUALITY_MODEL`).
5. Set the route in the Cloudflare dashboard (Workers -> sui-lua-ai -> Settings -> Domains/Routes) to
   `sui-lua-ai.<account>.workers.dev/*` so the chat path stays `/api/generate`.
6. Chat front-end points at the worker: `window.SUI_LUA_AI_API = "https://sui-lua-ai.<account>.workers.dev/api/generate";`

Without the secret the worker answers `{ ok: false, error: "no_api_key", text: "SUI_AI_LLM_UNAVAILABLE" }`;
the site falls back to the local recipe generator.
