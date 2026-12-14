// Серверная часть плагина: у окна нет файловой системы, поэтому скан воркшопа
// и раздача файлов живут в процессе OpenCode, отдельным HTTP-сервером на 127.0.0.1.
const path = require("node:path")
const { configPath, readConfig } = require("./lib/config.cjs")
const { startServer } = require("./lib/server.cjs")
const { claim, release, serveOnce, stateOf } = require("./lib/serve-once.cjs")

const warn = (message, err) => console.warn("[wallpaper] " + message + (err && err.message ? ": " + err.message : ""))

// Форма экспорта как у рабочих серверных плагинов (memory-graph): Plugin.define.
// Если модуль в этом процессе не резолвится, остаётся голый { id, setup } —
// схема загрузчика принимает оба вида.
let define = (value) => value
try {
  const sdk = require("@opencode/plugin")
  const api = sdk && (sdk.Plugin || (sdk.default && sdk.default.Plugin))
  if (api && typeof api.define === "function") define = (value) => api.define(value)
} catch (err) {
  warn("@opencode/plugin недоступен, экспорт без Plugin.define", err)
}

const dirsOf = (config) =>
  [config.workshop, ...(Array.isArray(config.extraDirs) ? config.extraDirs : [])].filter(
    (dir) => typeof dir === "string" && dir,
  )

function startOwnServer() {
  const config = readConfig(configPath())
  return startServer({
    configFile: configPath(),
    vendorDir: path.join(__dirname, "vendor"),
    dirs: dirsOf(config),
  }).then((server) => {
    console.log("[wallpaper] сервер на " + server.url)
    return server
  })
}

module.exports = define({
  id: "wallpaper",
  async setup(ctx) {
    // Состояние процесса, а не модуля: у каждого workspace свой модульный инстанс,
    // но сервер должен быть один.
    const state = stateOf()
    const mine = claim(state)
    let server
    try {
      server = await serveOnce(state, startOwnServer)
    } catch (err) {
      return warn("сервер не поднялся", err)
    }
    if (ctx && typeof ctx.onCleanup === "function") {
      // Гасим только свой инстанс и только если его не переиспользовал более
      // поздний setup: иначе поздний unload убивает живой сервер (гонка reload).
      ctx.onCleanup(() => release(state, server, mine))
    }
  },
})
