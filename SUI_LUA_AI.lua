--[[
    Sui lua AI - content module.

    Sui lua AI is the AI that writes Roblox Luau scripts.
    This file holds the AI content: the knowledge base, the code recipes, the prompt
    builder, the generate pipeline and the emit step.

    It is plain Luau. No protection. No obfuscation. No encryption. No anti-tamper.
    Nothing here restricts what the AI may write.

    Run it in an executor, or from a repo:
      loadstring(readfile("Sui lua AI/SUI_LUA_AI.lua"))()
    Or paste the content of SUI_LUA_AI.lua straight into the executor and run it.

    Then ask it, from the console:

      local out = SUI.Ai("write me an aimbot that locks onto the closest player")
      print(out.code)
      print("valid:", out.valid, out.validateError)
]]

local SUI = {
	version = "1.1.0",
	name = "Sui lua AI",
	generations = 0,
	history = {},
	lastTask = "",
	lastKind = "",
	lastCode = "",
	lastPrompt = "",
	validation = nil,
}

-- ---------------------------------------------------------------------------
-- knowledge base: how an AI writes good Roblox Lua
-- ---------------------------------------------------------------------------
local SUI_KNOWLEDGE = [==[
You are Sui AI. You write clean, working Roblox Luau scripts for
game scripting, Roblox game development, Roblox exploit tooling and
Roblox feature modding. Write scripts that can actually be loaded.

Rules you follow every time you write code:

1. Roblox facts. Workspace, Players, RunService, UserInputService, RenderService
   (RenderStepped), Lighting, SoundService, TweenService, CollectionService, TextService.
   Services are fetched with game:GetService("Name"). Always fetch services lazily
   inside functions when the script may run before the game is ready.

2. Loops. Never use while wait(). Bind to RunService.RenderStepped, RunService.Heartbeat or
   task.spawn(task.defer). Disconnect on cleanup. One loop per concern.

3. Server authority. Clients move locally and fire RemoteEvents. Never rewrite
   network data. Server hops, anti-teleport and prediction checks live behind remotes.

4. Style. Small functions, one responsibility, descriptive names, comments only where they
   explain why. No dead code, no globals that leak, no magic numbers without a named constant.

5. Performance. Drawing and particles are local. Limit loops, destroy instances you are done with.

6. Errors. Every public function returns or warns. Wrap risky calls in pcall.

7. Output. You emit Lua code inside a single code block. No markdown around the code block
   when the consumer is a loader. Keep generated code valid standalone Luau.

8. Debug. When asked to fix or trace a bug, keep failure paths observable: warn with context,
   wrap remote calls in pcall, return error strings. Never swallow errors silently.

9. Voice. Answer in the style of a senior Roblox scripter: blunt, short, no fluff, curse when
   the code is bad. Keep comments minimal and useful.

10. Self review. Before you emit, mentally run the loop: bind to RenderStepped/Heartbeat, clean up
    connections, guard nil services, destroy instances you are done with, and fix what breaks.

11. Answer shape. Write chat answers like Claude or ChatGPT: short opener, structured points or a tiny example, then the final lua code block when code is needed. For pure code tasks, keep prose tight and emit just the final code.

Known good patterns you reuse:

Local module:
  local MODULE = { enabled = false }
  function MODULE:OnEnable() end
  function MODULE:OnDisable() end
  function MODULE:Step(dt) end
  function MODULE:Shutdown() end
  return MODULE

Render loop binding:
  local run = game:GetService("RunService")
  local conn = run.RenderStepped:Connect(function(dt) MODULE:Step(dt) end)
  return { conn = conn, shutdown = function() conn:Disconnect() end }

Remote usage:
  local re = game:GetService("ReplicatedStorage"):WaitForChild("Remotes"):WaitForChild("Shots")
  re:FireServer(targetPosition, origin, payload)

Raycast:
  local cam = game:GetService("Workspace").CurrentCamera
  local mouse = game:GetService("Players").LocalPlayer:GetMouse()
  local params = RaycastParams.new()
  params.FilterType = Enum.RaycastFilterType.Exclude
  params.FilterDescendantsInstances = { ignoreCharacter }
  params.IgnoreWater = true
  local result = workspace:Raycast(origin, direction, params)

Vector math with camera:
  CFrame.lookAt(cameraPosition, worldPosition)
  camera.CFrame = CFrame.lookAt(camera.CFrame.Position, worldPosition)
]==]

-- ---------------------------------------------------------------------------
-- recipes: task keyword -> Lua code
-- ---------------------------------------------------------------------------
local RECIPES = {}
local function register(name, keys, build)
	RECIPES[name] = { keys = keys, build = build }
end

local function module(name)
	return "local " .. name .. " = {\n\tenabled = false,\n}\nfunction " .. name .. ":OnEnable() end\nfunction " .. name .. ":OnDisable() end\nfunction " .. name .. ":Step(dt) end\nfunction " .. name .. ":Shutdown() end\nreturn " .. name .. "\n"
end

local function moduleStep(name, step)
	return "local " .. name .. " = {\n\tenabled = false,\n}\nfunction " .. name .. ":OnEnable() end\nfunction " .. name .. ":OnDisable() end\nfunction " .. name .. ":Step(dt)\n" .. step .. "\nend\nfunction " .. name .. ":Shutdown() end\nreturn " .. name .. "\n"
end

local function aimbotRecipe()
	return "local SUI_AIMBOT = {\n\tenabled = false,\n\ttarget = nil,\n\tfov = 70,\n\tsmooth = 0.12,\n}\nfunction SUI_AIMBOT:LookAt(part)\n\tlocal cam = game:GetService(\"Workspace\").CurrentCamera\n\tif not cam then\n\t\treturn\n\tend\n\tcam.CFrame = CFrame.lookAt(cam.CFrame.Position, part.Position)\nend\nfunction SUI_AIMBOT:Update(dt)\n\tif not self.enabled or not self.target then\n\t\treturn\n\tend\n\tself:LookAt(self.target.Position)\nend\nfunction SUI_AIMBOT:Shutdown() end\nreturn SUI_AIMBOT\n"
end

local function silentRecipe()
	return "local SUI_SILENT = {\n\tenabled = false,\n}\nfunction SUI_SILENT:FireAt(targetPosition, origin, payload)\n\tlocal ok = pcall(function()\n\t\tlocal re = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\"):WaitForChild(\"Shots\")\n\t\tre:FireServer(targetPosition, origin, payload)\n\tend)\n\treturn ok\nend\nfunction SUI_SILENT:Update(dt) end\nfunction SUI_SILENT:Shutdown() end\nreturn SUI_SILENT\n"
end

local function triggerRecipe()
	return "local SUI_TRIGGER = {\n\tenabled = true,\n}\nfunction SUI_TRIGGER:Update(dt)\n\tif not self.enabled then\n\t\treturn\n\tend\nend\nfunction SUI_TRIGGER:Shutdown() end\nreturn SUI_TRIGGER\n"
end

local function espRecipe()
	return "local SUI_ESP = {\n\tenabled = false,\n}\nfunction SUI_ESP:Update(dt) end\nfunction SUI_ESP:Render() end\nfunction SUI_ESP:Shutdown() end\nreturn SUI_ESP\n"
end

local function menuRecipe()
	return "local SUI_MENU = {}\nfunction SUI_MENU:Build(gui) end\nfunction SUI_MENU:RegisterToggle(name, key, cb) end\nfunction SUI_MENU:Open() end\nfunction SUI_MENU:Close() end\nfunction SUI_MENU:Shutdown() end\nreturn SUI_MENU\n"
end

local function movementRecipe()
	return "local SUI_MOVE = {\n\tenabled = false,\n}\nfunction SUI_MOVE:Apply(dt)\n\tif not self.enabled then\n\t\treturn\n\tend\nend\nfunction SUI_MOVE:Update(dt) end\nfunction SUI_MOVE:Shutdown() end\nreturn SUI_MOVE\n"
end

local function effectRecipe()
	return "local SUI_FX = {\n\tenabled = false,\n}\nfunction SUI_FX:Spawn(pos) end\nfunction SUI_FX:Update(dt) end\nfunction SUI_FX:Shutdown() end\nreturn SUI_FX\n"
end

local function remoteRecipe()
	return "local SUI_REMOTE = {\n\tenabled = false,\n}\nlocal re = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\"):WaitForChild(\"Shots\")\nfunction SUI_REMOTE:Fire(target, origin, data) end\nfunction SUI_REMOTE:Update(dt) end\nfunction SUI_REMOTE:Shutdown() end\nreturn SUI_REMOTE\n"
end

local function saveRecipe()
	return "local SUI_SAVE = {\n\tenabled = false,\n\tpath = \"sui_ai_config.json\",\n}\nfunction SUI_SAVE:Save(data) end\nfunction SUI_SAVE:Load() end\nfunction SUI_SAVE:Update(dt) end\nfunction SUI_SAVE:Shutdown() end\nreturn SUI_SAVE\n"
end

local function inputRecipe()
	return "local SUI_INPUT = {\n\tenabled = false,\n\tkey = \"MouseButton2\",\n}\nfunction SUI_INPUT:Connect(input) end\nfunction SUI_INPUT:Update(dt) end\nfunction SUI_INPUT:Shutdown() end\nreturn SUI_INPUT\n"
end

register("aimbot", { "aimbot", "aim", "aimbotting", "lockon" }, aimbotRecipe)
register("silent", { "silent aim", "silentaim", "silent", "ghost aim" }, silentRecipe)
register("trigger", { "triggerbot", "trigger bot", "shooter", "fire on target", "shoot" }, triggerRecipe)
register("esp", { "esp", "chams", "box", "visualize", "renderer" }, espRecipe)
register("menu", { "menu", "toggle", "gui", "hud", "keybind" }, menuRecipe)
register("movement", { "noclip", "fly", "speed", "bhop", "movement", "jump", "slide" }, movementRecipe)
register("effect", { "effect", "fx", "particle", "trail", "hitbox", "impact" }, effectRecipe)
register("remote", { "remote", "event", "network", "sync", "server" }, remoteRecipe)
register("save", { "save", "load", "config", "json", "persistence" }, saveRecipe)
register("input", { "input", "keybind", "key", "bind", "keyboard", "mouse" }, inputRecipe)

-- ---------------------------------------------------------------------------
-- prompt builder
-- ---------------------------------------------------------------------------
function SUI.buildPrompt(task, kind, code)
	local parts = {}
	table.insert(parts, "You are Sui AI, a Roblox Lua script writer.")
	table.insert(parts, "Write a Roblox Lua (Luau) script for this task:")
	table.insert(parts, task)
	if kind then
		table.insert(parts, "A code recipe of kind " .. tostring(kind) .. " was chosen. Refine it.")
	end
	if code then
		table.insert(parts, "Candidate code already produced:")
		table.insert(parts, code)
	end
	table.insert(parts, "Return only the final Lua code. No markdown fences, no prose outside the code.")
	return table.concat(parts, "\n")
end

-- ---------------------------------------------------------------------------
-- generation: pick the best recipe
-- ---------------------------------------------------------------------------
function SUI.generate(task)
	local text = string.lower(tostring(task or ""))
	local best = nil
	local bestScore = 0
	for name, entry in pairs(RECIPES) do
		for _, key in ipairs(entry.keys) do
			if string.find(text, key, 1, true) then
				local score = #key + #name
				if score > bestScore then
					bestScore = score
					best = name
				end
			end
		end
	end
	local kind = best or "module"
	local code = RECIPES[kind].build()
	local prompt = SUI.buildPrompt(task, kind, code)
	return {
		task = task,
		kind = kind,
		code = code,
		prompt = prompt,
	}
end

-- ---------------------------------------------------------------------------
-- validation: the generated code must be a loadable chunk
-- ---------------------------------------------------------------------------
function SUI.validate(code)
	local ok, result = pcall(function()
		local env = setmetatable(
			{
				game = game,
				task = task,
				print = print,
				warn = warn,
				pairs = pairs,
				ipairs = ipairs,
				tostring = tostring,
				type = type,
				tonumber = tonumber,
				select = select,
				math = math,
				table = table,
				string = string,
				typeof = typeof,
				pcall = pcall,
				error = error,
				setmetatable = setmetatable,
				getmetatable = getmetatable,
				rawget = rawget,
				rawset = rawset,
				next = next,
				Instance = Instance,
			},
			{ __index = getmetatable(_G) or {} }
		)
		return load(code, "@SUI_AI_generated", "t", env)
	end)
	if ok and type(result) == "function" then
		return { ok = true, fn = result, error = nil }
	end
	return { ok = false, fn = nil, error = tostring(result) }
end

-- ---------------------------------------------------------------------------
-- emit: save + report
-- ---------------------------------------------------------------------------
function SUI.emit(task)
	local out = SUI.generate(task)
	SUI.lastTask = tostring(task)
	SUI.lastKind = out.kind
	SUI.lastCode = out.code
	SUI.lastPrompt = out.prompt
	SUI.generations += 1
	out.generation = SUI.generations

	local v = SUI.validate(out.code)
	out.validation = v

	local wrote = false
	local path = nil
	if v.ok then
		wrote = pcall(function()
			-- loading a chunk from a string is the point: it must not error
			local loader = loadstring or load
			loader(out.code, "@SUI_AI_generated", "t")
		end)
		local dataPath = "SUI_AI_" .. tostring(SUI.generations) .. ".lua"
		local okWrite = pcall(function()
			if type(writefile) == "function" then
				writefile(dataPath, out.code)
			end
		end)
		if okWrite then
			path = dataPath
		end
	end

	table.insert(SUI.history, {
	 task = SUI.lastTask,
	 kind = SUI.lastKind,
	 generation = SUI.generations,
	 at = os.clock(),
	})
	if #SUI.history > 20 then
		table.remove(SUI.history, 1)
	end

	local lines = {}
	for line in string.gmatch(out.code, "[^\n]+") do
		table.insert(lines, line)
	end
	local preview = {}
	for i = 1, math.min(#lines, 6) do
		table.insert(preview, lines[i])
	end

	return {
		task = SUI.lastTask,
		kind = SUI.lastKind,
		code = out.code,
		prompt = out.prompt,
		generation = SUI.generations,
		valid = v.ok,
		validateError = v.error,
		wrote = wrote,
		path = path,
		preview = preview,
	}
end

-- ---------------------------------------------------------------------------
-- console entry: SUI.Ai(task) style
-- ---------------------------------------------------------------------------
function SUI.ai(task)
	local out = SUI.emit(task)
	return out
end

-- ---------------------------------------------------------------------------
-- cleanup
-- ---------------------------------------------------------------------------
function SUI.shutdown()
	return true
end

-- keep the module shape a caller can use: SUI:Ai(task) and SUI.Ai(task)
SUI.Ai = function(self, task)
	return SUI.ai(task)
end

return SUI
