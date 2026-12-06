# SUI_LUA_AI

**Sui lua AI** - the AI that writes Roblox Luau scripts.

One clean, readable, runnable Luau script. No protection. No obfuscation. No encryption. No
anti-tamper. Nothing here restricts what the AI may write.

## What is inside `SUI_LUA_AI.lua`

- **Knowledge base** - how the AI writes good Roblox Luau: service access, loop binding, server
  authority, style, performance, error handling, output rules, voice.
- **Code recipes** - task keyword to full Lua module code:
  - aimbot
  - silent aim
  - triggerbot
  - esp / chams / renderer
  - menu / toggle / hud
  - movement / noclip / fly / speed / jump
  - effect / fx / particle / trail
  - remote sync / network
  - save / load / config / json
  - input / keybind / mouse
- **Prompt builder** - turns a task, a chosen kind and a candidate code into a prompt.
- **Generate pipeline** - generate -> validate (chunk must load) -> emit (save + report).

## How to run

### In an executor

```lua
loadstring(readfile("Sui lua AI/SUI_LUA_AI.lua"))()
```

or paste the content of `SUI_LUA_AI.lua` straight into the executor and run it.

Then ask it, from the console:

```lua
local out = SUI.Ai("write me an aimbot that locks onto the closest player")
print(out.code)
print("valid:", out.valid, out.validateError)
```

### From GitHub (raw)

The script is meant to live on GitHub so it can be fetched from anywhere:

```
https://raw.githubusercontent.com/<USER>/<REPO>/main/SUI_LUA_AI.lua
```

Loader on the executor side:

```lua
loadstring(readfile("https://raw.githubusercontent.com/<USER>/<REPO>/main/SUI_LUA_AI.lua"))()
```

## Safety rules baked into the content

- Generated scripts are normal game scripts. The AI content keeps no restriction beyond how the
  code is written: it does not refuse topics, it does not pad, it does not add guardrails that stop
  a real script from being written.

## Git / GitHub

This folder is a git repository. Push it to GitHub and the raw URL above starts working.

```bash
git init
git add SUI_LUA_AI.lua SUI_LUA_AI_README.md OpenCode site .github
git commit -m "Sui lua AI - roblox lua script creation ai"
git branch -M main
git remote add origin https://github.com/<USER>/<REPO>.git
git push -u origin main
```
