const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const http = require("node:http")
const path = require("node:path")
const { startServer } = require("../lib/server.cjs")

const MARK = { "x-oc-wallpaper": "1" }

// Свой порт на фикстуру: иначе пул keep-alive у fetch переиспользует сокет
// сервера, который предыдущий тест уже закрыл, и запрос падает с fetch failed.
let nextPort = 29900

async function fixture() {
  const port = nextPort++
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ocw-srv-"))
  const shop = path.join(root, "shop")
  const id = "42"
  fs.mkdirSync(path.join(shop, id), { recursive: true })
  fs.writeFileSync(path.join(shop, id, "project.json"), JSON.stringify({ type: "scene", title: "Тест" }))
  fs.writeFileSync(path.join(shop, id, "scene.pkg"), Buffer.alloc(1024, 7))
  fs.writeFileSync(path.join(shop, id, "preview.jpg"), Buffer.from("img"))
  const vendor = path.join(root, "vendor")
  fs.mkdirSync(vendor)
  fs.writeFileSync(path.join(vendor, "webwallgl.global.min.js"), "window.WebWallGL={}")
  const configFile = path.join(root, "wallpaper.json")
  const server = await startServer({ configFile, vendorDir: vendor, dirs: [shop], portStart: port })
  return { server, configFile, vendor, id }
}

async function get(url) {
  const res = await fetch(url)
  return { status: res.status, headers: res.headers, body: await res.text() }
}

function post(url, body, headers = MARK) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

test("state несёт маркер плагина и pid", async () => {
  const { server } = await fixture()
  const state = JSON.parse((await get(`${server.url}/state`)).body)
  assert.equal(state.plugin, "oc-wallpaper")
  assert.equal(typeof state.pid, "number")
  assert.equal(state.list.length, 1)
  await server.close()
})

test("каждый ответ помечен заголовком", async () => {
  const { server } = await fixture()
  assert.equal((await get(`${server.url}/list`)).headers.get("x-oc-wallpaper"), "1")
  await server.close()
})

test("asset отдаёт байты, thumb — превью, несуществующий id — 404", async () => {
  const { server, id } = await fixture()
  const asset = await fetch(`${server.url}/asset/${id}`)
  assert.equal(asset.status, 200)
  assert.equal((await asset.arrayBuffer()).byteLength, 1024)
  assert.equal((await get(`${server.url}/thumb/${id}`)).body, "img")
  assert.equal((await get(`${server.url}/asset/nope`)).status, 404)
  await server.close()
})

test("site фон отдаётся с Range", async () => {
  const { server, id } = await fixture()
  const res = await fetch(`${server.url}/asset/${id}`, { headers: { range: "bytes=0-9" } })
  assert.equal(res.status, 206)
  assert.equal((await res.arrayBuffer()).byteLength, 10)
  await server.close()
})

test("select пишет current в конфиг, settings сливает настройки", async () => {
  const { server, configFile, id } = await fixture()
  await post(`${server.url}/select`, { id })
  assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).current, id)
  await post(`${server.url}/settings`, { dim: 0.4 })
  assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).dim, 0.4)
  await server.close()
})

test("сцена больше 250 МБ помечается как недопустимая", async () => {
  const { server, id } = await fixture()
  const big = path.join(path.dirname(server.configFile), "shop", id, "scene.pkg")
  fs.writeFileSync(big, Buffer.alloc(1))
  fs.truncateSync(big, 251 * 1024 * 1024)
  const state = JSON.parse((await get(`${server.url}/state`)).body)
  assert.equal(state.list[0].tooBig, true)
  assert.equal((await get(`${server.url}/asset/${id}`)).status, 413)
  await server.close()
})

test("порт занят — берёт следующий из диапазона", async () => {
  const blocker = http.createServer(() => {})
  await new Promise((resolve) => blocker.listen(29811, "127.0.0.1", resolve))
  const { server } = await fixture()
  const other = await startServer({ configFile: server.configFile, vendorDir: path.dirname(server.configFile), dirs: [], portStart: 29811 })
  assert.equal(other.port, 29812)
  await other.close()
  await server.close()
  await new Promise((resolve) => blocker.close(resolve))
})

test("невалидный Range — 416, сквозной Range — 416", async () => {
  const { server, id } = await fixture()
  assert.equal((await get(`${server.url}/asset/${id}`)).status, 200)
  const bad = await fetch(`${server.url}/asset/${id}`, { headers: { range: "bytes=9999-" } })
  assert.equal(bad.status, 416)
  assert.equal(bad.headers.get("content-range"), "bytes */1024")
  const suffix = await fetch(`${server.url}/asset/${id}`, { headers: { range: "bytes=-10" } })
  assert.equal(suffix.status, 416)
  await server.close()
})

test("битый JSON в POST — 400, сервер жив", async () => {
  const { server } = await fixture()
  for (const route of ["/select", "/settings"]) {
    const res = await post(`${server.url}${route}`, "{ битый")
    assert.equal(res.status, 400)
  }
  assert.equal((await get(`${server.url}/state`)).status, 200)
  await server.close()
})

test("client.js отдаётся из lib, webwallgl.js — из vendor, отсутствующий — 404", async () => {
  const { server, vendor } = await fixture()
  const client = await get(`${server.url}/client.js`)
  assert.match(client.headers.get("content-type"), /text\/javascript/)
  assert.match(client.body, /__ocWallpaperClient/)
  assert.equal((await get(`${server.url}/webwallgl.js`)).body, "window.WebWallGL={}")
  fs.rmSync(path.join(vendor, "webwallgl.global.min.js"))
  assert.equal((await get(`${server.url}/webwallgl.js`)).status, 404)
  await server.close()
})

test("style.css отдаёт стекло из текущего конфига", async () => {
  const { server } = await fixture()
  await post(`${server.url}/settings`, { blur: 3, glass: { opacity: 0.2 } })
  const res = await get(`${server.url}/style.css`)
  assert.equal(res.status, 200)
  assert.match(res.headers.get("content-type"), /text\/css/)
  assert.equal(res.headers.get("x-oc-wallpaper"), "1")
  assert.match(res.body, /rgba\(4, 2, 8, 0\.2\)/)
  assert.match(res.body, /filter: blur\(3px\)/)
  await server.close()
})

test("POST без application/json — 415, конфиг не тронут", async () => {
  const { server, configFile, id } = await fixture()
  for (const route of ["/select", "/settings", "/reload"]) {
    const res = await fetch(`${server.url}${route}`, { method: "POST", headers: MARK, body: JSON.stringify({ id, dim: 0.5 }) })
    assert.equal(res.status, 415, route)
  }
  const text = await fetch(`${server.url}/select`, {
    method: "POST",
    headers: { ...MARK, "content-type": "text/plain" },
    body: JSON.stringify({ id }),
  })
  assert.equal(text.status, 415)
  assert.equal(fs.existsSync(configFile), false)
  await server.close()
})

test("close освобождает порт и не бросает повторно", async () => {
  const { server } = await fixture()
  const { port } = server
  await server.close()
  await server.close()
  const again = await startServer({ configFile: server.configFile, vendorDir: path.dirname(server.configFile), dirs: [], portStart: port })
  assert.equal(again.port, port)
  await again.close()
})

// --- fix round 1 ---

test("file из project.json с ../ не отдаётся", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ocw-trav-"))
  const shop = path.join(root, "shop")
  const id = "1"
  fs.mkdirSync(path.join(shop, id), { recursive: true })
  fs.writeFileSync(path.join(root, "secret.txt"), "SECRET")
  fs.writeFileSync(path.join(shop, id, "project.json"), JSON.stringify({ type: "video", file: "../../secret.txt", title: "Дыра" }))
  const server = await startServer({ configFile: path.join(root, "w.json"), vendorDir: root, dirs: [shop], portStart: 29831 })
  assert.equal((await get(`${server.url}/asset/${id}`)).status, 404)
  assert.ok(!(await get(`${server.url}/state`)).body.includes("SECRET"))
  assert.ok(!(await get(`${server.url}/list`)).body.includes("SECRET"))
  await server.close()
})

test("обрыв загрузки не роняет сервер", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ocw-abort-"))
  const shop = path.join(root, "shop")
  const id = "7"
  fs.mkdirSync(path.join(shop, id), { recursive: true })
  fs.writeFileSync(path.join(shop, id, "project.json"), JSON.stringify({ type: "video", file: "big.mp4", title: "Видео" }))
  fs.writeFileSync(path.join(shop, id, "big.mp4"), Buffer.alloc(8 * 1024 * 1024, 3))
  const server = await startServer({ configFile: path.join(root, "w.json"), vendorDir: root, dirs: [shop], portStart: 29841 })

  await new Promise((resolve) => {
    const req = http.get(`${server.url}/asset/${id}`, (res) => {
      res.once("data", () => {
        req.destroy()
        resolve()
      })
    })
    req.on("error", resolve)
  })
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.equal((await get(`${server.url}/state`)).status, 200)
  assert.equal((await fetch(`${server.url}/asset/${id}`)).status, 200)
  await server.close()
})

test("POST без маркера — 400, конфиг не тронут", async () => {
  const { server, configFile, id } = await fixture()
  assert.equal((await post(`${server.url}/select`, { id }, {})).status, 400)
  assert.equal((await post(`${server.url}/settings`, { dim: 0.9 }, {})).status, 400)
  assert.equal(fs.existsSync(configFile), false)
  await server.close()
})

test("settings игнорирует чужие ключи и не даёт включить скрипты", async () => {
  const { server, configFile, id } = await fixture()
  await post(`${server.url}/settings`, {
    dim: 0.5,
    allowScripts: { [id]: true },
    current: "подмена",
    extraDirs: ["C:\\"],
  })
  const saved = JSON.parse(fs.readFileSync(configFile, "utf8"))
  assert.equal(saved.dim, 0.5)
  assert.equal(saved.allowScripts, undefined)
  assert.equal(saved.current, undefined)
  assert.equal(saved.extraDirs, undefined)
  await server.close()
})

test("select несуществующего id — 404", async () => {
  const { server, configFile, id } = await fixture()
  assert.equal((await post(`${server.url}/select`, { id: "nope" })).status, 404)
  assert.equal(fs.existsSync(configFile), false)
  await server.close()
})

test("state и list не раскрывают путь на диске", async () => {
  const { server } = await fixture()
  const state = JSON.parse((await get(`${server.url}/state`)).body)
  const list = JSON.parse((await get(`${server.url}/list`)).body)
  assert.equal(state.list[0].dir, undefined)
  assert.equal(list[0].dir, undefined)
  assert.ok(!(await get(`${server.url}/list`)).body.includes(os.tmpdir().replace(/\\/g, "\\\\")))
  await server.close()
})

test("HEAD отдаёт заголовки без тела", async () => {
  const { server, id } = await fixture()
  const res = await fetch(`${server.url}/asset/${id}`, { method: "HEAD" })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get("content-length"), "1024")
  assert.equal((await res.text()).length, 0)
  await server.close()
})

// --- fix round 2: CORS и preflight ---

function options(url, origin) {
  return fetch(url, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "x-oc-wallpaper" },
  })
}

test("OPTIONS с Origin: null разрешает маркер", async () => {
  const { server } = await fixture()
  const res = await options(`${server.url}/select`, "null")
  assert.equal(res.status, 204)
  assert.equal(res.headers.get("access-control-allow-origin"), "null")
  assert.match(res.headers.get("access-control-allow-headers"), /x-oc-wallpaper/)
  assert.match(res.headers.get("access-control-allow-methods"), /POST/)
  assert.equal(res.headers.get("access-control-max-age"), "600")
  assert.equal(res.headers.get("x-oc-wallpaper"), "1")
  await server.close()
})

test("OPTIONS с localhost-портом разрешён, чужой origin — 403 без allow-headers", async () => {
  const { server } = await fixture()
  const own = await options(`${server.url}/select`, "http://127.0.0.1:5555")
  assert.equal(own.status, 204)
  assert.equal(own.headers.get("access-control-allow-origin"), "http://127.0.0.1:5555")

  const evil = await options(`${server.url}/select`, "https://evil.example")
  assert.equal(evil.status, 403)
  assert.equal(evil.headers.get("access-control-allow-headers"), null)
  assert.equal(evil.headers.get("x-oc-wallpaper"), "1")
  await server.close()
})

test("POST с чужим origin — 403, с Origin: null — проходит", async () => {
  const { server, configFile, id } = await fixture()
  assert.equal((await post(`${server.url}/select`, { id }, { ...MARK, origin: "https://evil.example" })).status, 403)
  assert.equal(fs.existsSync(configFile), false)

  assert.equal((await post(`${server.url}/select`, { id }, { ...MARK, origin: "null" })).status, 200)
  assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).current, id)
  await server.close()
})

test("GET сохраняет access-control-allow-origin: *", async () => {
  const { server } = await fixture()
  const res = await fetch(`${server.url}/list`, { headers: { origin: "https://evil.example" } })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get("access-control-allow-origin"), "*")
  await server.close()
})

// --- fix round 3: окно живёт на oc://renderer, а не на http ---

test("OPTIONS из окна на oc://renderer разрешён для всех POST-маршрутов", async () => {
  const { server } = await fixture()
  const pre = await fetch(`${server.url}/select`, {
    method: "OPTIONS",
    headers: {
      origin: "oc://renderer",
      "access-control-request-method": "POST",
      "access-control-request-headers": "x-oc-wallpaper,content-type",
    },
  })
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get("access-control-allow-origin"), "oc://renderer")
  assert.match(pre.headers.get("access-control-allow-headers"), /x-oc-wallpaper/)
  assert.match(pre.headers.get("access-control-allow-headers"), /content-type/)
  assert.match(pre.headers.get("access-control-allow-headers"), /range/)
  assert.match(pre.headers.get("access-control-allow-methods"), /GET/)
  assert.match(pre.headers.get("access-control-allow-methods"), /POST/)
  assert.match(pre.headers.get("access-control-allow-methods"), /OPTIONS/)
  assert.equal(pre.headers.get("x-oc-wallpaper"), "1")

  for (const route of ["/select", "/settings", "/reload"]) {
    assert.equal((await options(`${server.url}${route}`, "oc://renderer")).status, 204, route)
  }
  assert.equal((await options(`${server.url}/select`, "app://renderer")).status, 204)
  await server.close()
})

test("POST из окна на oc://renderer применяет выбор и настройки", async () => {
  const { server, configFile, id } = await fixture()
  assert.equal((await post(`${server.url}/select`, { id }, { ...MARK, origin: "oc://renderer" })).status, 200)
  assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).current, id)
  assert.equal((await post(`${server.url}/settings`, { dim: 0.7 }, { ...MARK, origin: "oc://renderer" })).status, 200)
  assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).dim, 0.7)
  // Чужой origin по-прежнему мимо, даже с маркером и JSON.
  assert.equal((await post(`${server.url}/select`, { id }, { ...MARK, origin: "https://evil.example" })).status, 403)
  await server.close()
})
