const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")
const { pipeline } = require("node:stream")
const { CLIENT_SOURCE } = require("./client.cjs")
const { DEFAULTS, readConfig, writeConfig } = require("./config.cjs")
const { scanWallpapers } = require("./scan.cjs")
const { glassCss } = require("./style.cjs")

const MAX_BYTES = 250 * 1048576
const MAX_BODY = 1048576
const SETTINGS_KEYS = [
  "dim",
  "blur",
  "fit",
  "glass",
  "enabled",
  "fps",
  "renderDpr",
  "brightness",
  "contrast",
  "saturation",
  "opacity",
  "posX",
  "posY",
  "zoom",
  "audio",
  "volume",
  "pauseOnBlur",
  "rotateSec",
  "veil",
  "textShadow",
  "presets",
]
// POST, которые меняют конфиг или список: только с JSON-телом.
const DATA_ROUTES = new Set(["/select", "/settings", "/reload", "/reset", "/delete"])
// Свои обои кладём в отдельную папку рядом с конфигом; только растровые картинки.
const UPLOAD_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"])
const UPLOAD_MAX = 100 * 1048576
const RESET_KEYS = [
  "dim",
  "blur",
  "fit",
  "glass",
  "brightness",
  "contrast",
  "saturation",
  "opacity",
  "posX",
  "posY",
  "zoom",
  "audio",
  "volume",
  "pauseOnBlur",
  "rotateSec",
  "veil",
  "textShadow",
]

const MIME = {
  ".pkg": "application/octet-stream",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".js": "text/javascript; charset=utf-8",
}

function mime(file) {
  return MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream"
}

// Окно OpenCode — чужой origin для 127.0.0.1:<port>. Свои: собственные протоколы
// приложения (окно живёт на oc://renderer, не на http), http-порты этой машины и
// file (его origin приходит как "null"). Origin задаёт браузер, подделать его
// чужая страница не может, поэтому список схем ничего не ослабляет.
function isTrustedOrigin(origin) {
  if (origin === "null") return true
  return /^(file:\/\/.*|(oc|app):\/\/.*|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/.test(origin)
}

// entry.file приходит из project.json: всё, что выходит за папку обоев, отдавать нельзя.
function inside(dir, name) {
  const base = path.resolve(dir)
  const file = path.resolve(base, name)
  return file.startsWith(base + path.sep) ? file : null
}

// null — файла нет или он вне папки обоев.
function assetOf(entry) {
  if (!entry || !entry.file) return null
  const file = inside(entry.dir, entry.file)
  if (!file) return null
  try {
    const st = fs.statSync(file)
    return st.isFile() ? { file, size: st.size } : null
  } catch {
    return null
  }
}

// Размер и лимит считаем по текущему файлу: обои могли скачаться после скана.
// dir наружу не отдаём — это путь Steam с именем пользователя.
function decorate(entry) {
  const { dir, ...rest } = entry
  const asset = assetOf(entry)
  const sizeMB = asset ? Math.round((asset.size / 1048576) * 10) / 10 : entry.sizeMB
  return { ...rest, sizeMB, tooBig: asset ? asset.size > MAX_BYTES : false }
}

// null — Range нет; false — Range невалиден; {start, end} — отдать часть.
// shortcut: suffix range (bytes=-5) не поддержан, вернуть при необходимости Safari.
function parseRange(header, size) {
  if (!header) return null
  const m = /^bytes=(\d+)-(\d*)$/.exec(header.trim())
  if (!m) return false
  const start = Number(m[1])
  const end = m[2] ? Number(m[2]) : size - 1
  if (start >= size || start > end) return false
  return { start, end: Math.min(end, size - 1) }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let tooLarge = false
    let done = false
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) tooLarge = true
      if (!tooLarge) chunks.push(chunk)
    })
    req.on("end", () => {
      done = true
      if (tooLarge) return reject(Object.assign(new Error("body too large"), { status: 413 }))
      resolve(Buffer.concat(chunks).toString("utf8"))
    })
    req.on("error", reject)
    req.on("close", () => {
      if (!done) reject(Object.assign(new Error("body aborted"), { status: 400 }))
    })
  })
}

function readBinary(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let tooLarge = false
    let done = false
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) tooLarge = true
      if (!tooLarge) chunks.push(chunk)
    })
    req.on("end", () => {
      done = true
      if (tooLarge) return reject(Object.assign(new Error("body too large"), { status: 413 }))
      resolve(Buffer.concat(chunks))
    })
    req.on("error", reject)
    req.on("close", () => {
      if (!done) reject(Object.assign(new Error("body aborted"), { status: 400 }))
    })
  })
}

async function readJson(req) {
  const raw = await readBody(req)
  let body
  try {
    body = JSON.parse(raw || "{}")
  } catch {
    throw Object.assign(new Error("bad json"), { status: 400 })
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("bad json"), { status: 400 })
  }
  return body
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener("listening", onListening)
      reject(err)
    }
    const onListening = () => {
      server.removeListener("error", onError)
      resolve()
    }
    server.once("error", onError)
    server.once("listening", onListening)
    server.listen(port, "127.0.0.1")
  })
}

async function startServer({ configFile, vendorDir, dirs, portStart = 29777, portTries = 11 }) {
  const customDir = path.join(path.dirname(configFile), "wallpapers")
  const rescans = () => {
    const custom = scanWallpapers([customDir]).map((e) => ({ ...e, user: true, preview: e.preview || e.file }))
    return [...custom, ...scanWallpapers(dirs)]
  }
  let entries = rescans()
  const config = () => readConfig(configFile)
  const find = (id) => entries.find((e) => e.id === id) ?? null
  const idOf = (route, prefix) => {
    try {
      return decodeURIComponent(route.slice(prefix.length))
    } catch {
      return ""
    }
  }

  function json(res, status, payload) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
    res.end(JSON.stringify(payload))
  }

  // pipeline вместо pipe: ошибка чтения не роняет процесс, обрыв запроса закрывает fd.
  function sendFile(res, file, size, range, head, type = mime(file)) {
    const headers = { "content-type": type, "accept-ranges": "bytes" }
    if (range) {
      headers["content-length"] = range.end - range.start + 1
      headers["content-range"] = `bytes ${range.start}-${range.end}/${size}`
    } else {
      headers["content-length"] = size
    }
    res.writeHead(range ? 206 : 200, headers)
    if (head) return res.end()
    pipeline(fs.createReadStream(file, range ? { start: range.start, end: range.end } : {}), res, () => {})
  }

  function sendAsset(res, req, id) {
    const entry = find(id)
    const asset = assetOf(entry)
    if (!asset) return json(res, 404, { error: "not found" })
    if (asset.size > MAX_BYTES) return json(res, 413, { error: "too big", sizeMB: Math.round((asset.size / 1048576) * 10) / 10 })
    const range = parseRange(req.headers.range, asset.size)
    if (range === false) {
      res.writeHead(416, { "content-range": `bytes */${asset.size}` })
      res.end()
      return
    }
    sendFile(res, asset.file, asset.size, range, req.method === "HEAD")
  }

  function sendVendor(res, name, head) {
    const file = vendorDir ? inside(vendorDir, name) : null
    let st = null
    try {
      st = file ? fs.statSync(file) : null
    } catch {
      st = null
    }
    if (!st || !st.isFile()) return json(res, 404, { error: "not found" })
    sendFile(res, file, st.size, null, head)
  }

  // В конфиг пускаем только настройки вида; current — исключительно через /select.
  function settingsPatch(body) {
    const patch = {}
    for (const key of SETTINGS_KEYS) {
      if (key in body) patch[key] = body[key]
    }
    return patch
  }

  async function handle(req, res) {
    res.setHeader("x-oc-wallpaper", "1")
    res.setHeader("access-control-allow-origin", "*")

    const url = new URL(req.url, "http://127.0.0.1")
    const route = url.pathname
    const post = req.method === "POST"
    const head = req.method === "HEAD"
    const origin = req.headers.origin

    // preflight: доверенному origin эхо-разрешение, чужому — отказ без allow-headers.
    if (req.method === "OPTIONS") {
      if (!origin || isTrustedOrigin(origin)) {
        res.writeHead(204, {
          "access-control-allow-origin": origin ?? "*",
          "access-control-allow-headers": "content-type, range, x-oc-wallpaper",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-max-age": "600",
        })
        return res.end()
      }
      res.writeHead(403)
      return res.end()
    }

    if (post) {
      if (origin && !isTrustedOrigin(origin)) return json(res, 403, { error: "origin" })
      // Маркер обязателен: чужая страница не поставит кастомный заголовок без preflight.
      if (req.headers["x-oc-wallpaper"] !== "1") return json(res, 400, { error: "missing marker" })
      // Без application/json браузер не сделает preflight, а маркер без preflight
      // не набрать чужой странице — вторая половина той же защиты.
      if (DATA_ROUTES.has(route) && !/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "content-type" })
      }
    }

    if (post && (route === "/select" || route === "/settings")) {
      const body = await readJson(req)
      if (route === "/select") {
        if (typeof body.id !== "string" || !body.id) return json(res, 400, { error: "id" })
        if (!find(body.id)) return json(res, 404, { error: "not found" })
        return json(res, 200, writeConfig(configFile, { current: body.id }))
      }
      return json(res, 200, writeConfig(configFile, settingsPatch(body)))
    }

    if (post && route === "/reload") {
      entries = rescans()
      return json(res, 200, entries.map(decorate))
    }

    if (post && route === "/reset") {
      await readJson(req)
      const patch = {}
      for (const key of RESET_KEYS) patch[key] = DEFAULTS[key]
      patch.glass = { ...DEFAULTS.glass }
      return json(res, 200, writeConfig(configFile, patch))
    }

    // Удалить можно только свои обои из customDir; чужие и пути вне папки — отказ.
    if (post && route === "/delete") {
      const body = await readJson(req)
      if (typeof body.id !== "string" || !body.id) return json(res, 400, { error: "id" })
      const entry = find(body.id)
      if (!entry || !entry.user) return json(res, 404, { error: "not found" })
      const dir = inside(customDir, entry.id)
      if (!dir) return json(res, 400, { error: "id" })
      fs.rmSync(dir, { recursive: true, force: true })
      entries = rescans()
      if (config().current === body.id) writeConfig(configFile, { current: "" })
      return json(res, 200, { ok: true })
    }

    // Своя картинка: тело — байты файла, имя в ?name=, сохраняем как обои-папку.
    if (post && route === "/upload") {
      const original = String(url.searchParams.get("name") || "image")
      const ext = path.extname(original).toLowerCase()
      if (!UPLOAD_EXT.has(ext)) return json(res, 415, { error: "format" })
      const data = await readBinary(req, UPLOAD_MAX)
      if (!data.length) return json(res, 400, { error: "empty" })
      const id = "user-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7)
      const dir = path.join(customDir, id)
      fs.mkdirSync(dir, { recursive: true })
      const fileName = "image" + ext
      fs.writeFileSync(path.join(dir, fileName), data)
      const title = path.basename(original, path.extname(original)).trim() || "Мои обои"
      fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify({ title, type: "picture", file: fileName }))
      entries = rescans()
      const entry = entries.find((e) => e.id === id)
      return json(res, 200, decorate(entry))
    }

    if (req.method !== "GET" && !head) return json(res, 405, { error: "method" })

    if (route === "/state") {
      return json(res, 200, { plugin: "oc-wallpaper", pid: process.pid, list: entries.map(decorate), config: config() })
    }
    if (route === "/list") return json(res, 200, entries.map(decorate))

    // Окно не может прочитать конфиг до первого fetch, а стекло зависит от него:
    // поэтому CSS считает сервер, а клиент кладёт ответ в <style>.
    if (route === "/style.css") {
      res.writeHead(200, { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" })
      return res.end(head ? undefined : glassCss(config()))
    }

    // Клиент живёт строкой в lib/client.cjs: файла vendor/client.js нет.
    if (route === "/client.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" })
      return res.end(head ? undefined : CLIENT_SOURCE)
    }
    if (route === "/webwallgl.js") return sendVendor(res, "webwallgl.global.min.js", head)

    if (route.startsWith("/asset/")) return sendAsset(res, req, idOf(route, "/asset/"))

    if (route.startsWith("/thumb/")) {
      const entry = find(idOf(route, "/thumb/"))
      const file = entry && entry.preview ? inside(entry.dir, entry.preview) : null
      let st = null
      try {
        st = file ? fs.statSync(file) : null
      } catch {
        st = null
      }
      if (!st || !st.isFile()) return json(res, 404, { error: "not found" })
      return sendFile(res, file, st.size, null, head)
    }

    return json(res, 404, { error: "not found" })
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.destroy()
      json(res, err.status ?? 500, { error: err.status ? err.message : "internal" })
    })
  })

  let port = portStart
  for (let i = 0; i < Math.max(1, portTries); i++) {
    try {
      await listen(server, portStart + i)
      port = portStart + i
      break
    } catch (err) {
      if (err.code !== "EADDRINUSE" || i === Math.max(1, portTries) - 1) throw err
    }
  }

  // Автосмена обоев: сервер сам двигает current, клиент подхватывает на опросе.
  let rotatedAt = Date.now()
  let rotatedId = null
  const rotateTimer = setInterval(() => {
    const current = config()
    const every = Number(current.rotateSec) || 0
    if (!(every > 0)) return
    if (rotatedId !== current.current) {
      rotatedId = current.current
      rotatedAt = Date.now()
      return
    }
    if (Date.now() - rotatedAt < every * 1000) return
    rotatedAt = Date.now()
    const valid = entries.filter((e) => !e.error && !e.tooBig)
    if (!valid.length) return
    const index = valid.findIndex((e) => e.id === current.current)
    const next = valid[(index + 1) % valid.length]
    writeConfig(configFile, { current: next.id })
    rotatedId = next.id
  }, 1000)

  let closing = null
  function close() {
    if (!closing) {
      clearInterval(rotateTimer)
      closing = new Promise((resolve) => {
        server.closeAllConnections?.()
        server.close(() => resolve())
      })
    }
    return closing
  }

  return { port, url: `http://127.0.0.1:${port}`, configFile, close }
}

module.exports = { startServer }
