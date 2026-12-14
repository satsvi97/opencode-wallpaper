const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

// Ищем папку воркшопа Wallpaper Engine среди типичных установок Steam.
function defaultWorkshop() {
  const candidates = [
    "C:/Program Files (x86)/Steam/steamapps/workshop/content/431960",
    "C:/Program Files/Steam/steamapps/workshop/content/431960",
    "D:/SteamLibrary/steamapps/workshop/content/431960",
    "D:/Steam/steamapps/workshop/content/431960",
    "E:/SteamLibrary/steamapps/workshop/content/431960",
    "E:/Steam/steamapps/workshop/content/431960",
  ]
  for (const dir of candidates) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir
    } catch {
      /* нет такой папки — пробуем следующую */
    }
  }
  return candidates[0]
}

const DEFAULTS = {
  enabled: true,
  // Папка Steam Workshop для Wallpaper Engine: скан без неё нечего показывать.
  workshop: defaultWorkshop(),
  fit: "cover",
  dim: 0.25,
  blur: 0,
  glass: { opacity: 0.55, blur: 14, left: 0.55, center: 0.55, right: 0.55 },
  fps: 30,
  renderDpr: 1,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  opacity: 1,
  posX: 50,
  posY: 50,
  zoom: 100,
  audio: false,
  volume: 50,
  pauseOnBlur: false,
  rotateSec: 0,
  veil: "#040208",
  textShadow: false,
  presets: {},
}

function configPath() {
  return path.join(os.homedir(), ".config", "opencode", "wallpaper.json")
}

function merge(base, patch) {
  const { glass, ...rest } = patch
  return { ...base, ...rest, glass: { ...base.glass, ...glass } }
}

function save(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + ".tmp", JSON.stringify(config, null, 2))
  fs.renameSync(file + ".tmp", file)
  return config
}

function writeConfig(file = configPath(), patch = {}) {
  return save(file, merge(readConfig(file), patch))
}

function readConfig(file = configPath()) {
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    // битый или отсутствующий файл: дефолты + перезапись
    return save(file, merge(DEFAULTS, {}))
  }
  return merge(DEFAULTS, raw && typeof raw === "object" ? raw : {})
}

module.exports = { DEFAULTS, configPath, readConfig, writeConfig }
