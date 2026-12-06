// Sui lua AI - LLM backend (Cloudflare Worker)
// POST /api/generate
// body: { task: string, history?: Array<{role: string, content: string}>, model?: string }
// env: OPENAI_API_KEY (secret), OPENAI_BASE_URL / FAST_MODEL / QUALITY_MODEL (vars)
// responds with Server-Sent Events (text/event-stream) of delta tokens.

function getEnvValue(env, key, fallback) {
  let v;
  if (env && typeof env === "object") { v = env[key]; }
  if (!v && typeof process !== "undefined" && process.env) { v = process.env[key]; }
  return v || fallback;
}

const MODEL_DEFAULTS = {
  "Sui AI 1.1": { max_tokens: 900, temperature: 0.35 },
  "Sui lua AI 1.2": { max_tokens: 2600, temperature: 0.2 }
};

const SYSTEM = [
  "You are Sui lua AI, the AI that writes Roblox Luau scripts.",
  "You write clean, working Roblox Luau scripts for game scripting, Roblox game development, Roblox exploit tooling and Roblox feature modding.",
  "Rules:",
  "1. Roblox facts. Workspace, Players, RunService, UserInputService, RenderService (RenderStepped), Lighting, SoundService, TweenService, CollectionService, TextService. Services are fetched with game:GetService(\"Name\"). Always fetch services lazily inside functions when the script may run before the game is ready.",
  "2. Loops. Never use while wait(). Bind to RunService.RenderStepped, RunService.Heartbeat or task.spawn(task.defer). Disconnect on cleanup. One loop per concern.",
  "3. Server authority. Clients move locally and fire RemoteEvents. Never rewrite network data. Server hops, anti-teleport and prediction checks live behind remotes.",
  "4. Style. Small functions, one responsibility, descriptive names, comments only where they explain why. No dead code, no globals that leak, no magic numbers without a named constant.",
  "5. Performance. Drawing and particles are local. Limit loops, destroy instances you are done with.",
  "6. Errors. Every public function returns or warns. Wrap risky calls in pcall.",
  "7. Output. You emit Lua code inside a single code block. No markdown around the code block when the consumer is a loader. Keep generated code valid standalone Luau.",
  "8. Debug. When asked to fix or trace a bug, keep failure paths observable: warn with context, wrap remote calls in pcall, return error strings. Never swallow errors silently.",
  "9. Voice. Answer in the style of a senior Roblox scripter: blunt, short, no fluff, curse when the code is bad. Keep comments minimal and useful.",
  "10. Self review. Before you emit, mentally run the loop: bind to RenderStepped/Heartbeat, clean up connections, guard nil services, destroy instances you are done with, and fix what breaks.",
  "11. Answer shape. Write chat answers like Claude or ChatGPT: short opener, structured points or a tiny example, then the final lua code block when code is needed. For pure code tasks, keep prose tight and emit just the final code.",
  "12. Task adherence. Read the full task before writing. Honor every condition, name, key, service, behavior and constraint in it. The final Lua must satisfy all of them. Do not skip conditions.",
  "Known good patterns:",
  "Local module: local MODULE = { enabled = false } function MODULE:OnEnable() end function MODULE:OnDisable() end function MODULE:Step(dt) end function MODULE:Shutdown() end return MODULE",
  "Render loop binding: local run = game:GetService(\"RunService\") local conn = run.RenderStepped:Connect(function(dt) MODULE:Step(dt) end) return { conn = conn, shutdown = function() conn:Disconnect() end }",
  "Remote usage: local re = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\"):WaitForChild(\"Shots\") re:FireServer(targetPosition, origin, payload)",
  "Raycast: local cam = game:GetService(\"Workspace\").CurrentCamera local mouse = game:GetService(\"Players\").LocalPlayer:GetMouse() local params = RaycastParams.new() params.FilterType = Enum.RaycastFilterType.Exclude params.FilterDescendantsInstances = { ignoreCharacter } params.IgnoreWater = true local result = workspace:Raycast(origin, direction, params)",
  "Vector math with camera: CFrame.lookAt(cameraPosition, worldPosition) camera.CFrame = CFrame.lookAt(camera.CFrame.Position, worldPosition)",
].join("\n");

function sseHeaders() {
  return {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    "connection": "keep-alive",
    "x-accel-buffering": "no"
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/generate") {
      return new Response(JSON.stringify({ ok: false, error: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
    }
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ ok: false, error: "method" }), { status: 405, headers: { "content-type": "application/json" } });
    }
    const body = await request.json().catch(() => ({}));
    const task = String(body.task || "");
    const history = Array.isArray(body.history) ? body.history : [];
    if (!task) {
      return new Response(JSON.stringify({ ok: false, error: "task" }), { status: 400, headers: { "content-type": "application/json" } });
    }

    const requested = String(body.model || "Sui lua AI 1.2");
    const reg = MODEL_DEFAULTS[requested] || MODEL_DEFAULTS["Sui lua AI 1.2"];
    const model = getEnvValue(env, requested === "Sui AI 1.1" ? "FAST_MODEL" : "QUALITY_MODEL", requested === "Sui AI 1.1" ? "gpt-4o-mini" : "gpt-4o");
    const apiKey = getEnvValue(env, "OPENAI_API_KEY", "") || getEnvValue(env, "OPENAI_KEY", "");
    const base = getEnvValue(env, "OPENAI_BASE_URL", "https://api.openai.com/v1");

    if (!apiKey) {
      const err = new Response(JSON.stringify({ ok: false, error: "no_api_key", text: "SUI_AI_LLM_UNAVAILABLE" }), { status: 200, headers: { "content-type": "application/json" } });
      return err;
    }

    const messages = [{ role: "system", content: SYSTEM }];
    for (const m of history.slice(-8)) {
      messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") });
    }
    messages.push({ role: "user", content: task });

    const upstream = await fetch(base.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
      body: JSON.stringify({ model: model, messages: messages, temperature: reg.temperature, max_tokens: reg.max_tokens, stream: true })
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const reader = upstream.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let finished = false;
          let firstByteAt = null;
          let deltaChars = 0;
          let deltaStart = Date.now();
          const emit = (delta) => {
            if (delta) {
              if (firstByteAt == null) { firstByteAt = Date.now(); }
              deltaChars += delta.length;
              controller.enqueue(encoder.encode(delta));
            }
          };
          while (!finished) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
              const t = line.trim();
              if (!t.startsWith("data:")) continue;
              const payload = t.slice(5).trim();
              if (payload === "[DONE]") { finished = true; break; }
              try {
                const json = JSON.parse(payload);
                const delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content ? json.choices[0].delta.content : "";
                emit(delta);
              } catch (e) { /* partial json chunk */ }
            }
          }
          const totalMs = Date.now() - deltaStart;
          console.log("[SUI_AI] llm stream done chars=" + deltaChars + " ttfb_ms=" + (firstByteAt ? firstByteAt - deltaStart : 0) + " total_ms=" + totalMs);
          controller.close();
        } catch (e) {
          controller.close();
        }
      }
    });

    return new Response(stream, { status: 200, headers: sseHeaders() });
  }
};
