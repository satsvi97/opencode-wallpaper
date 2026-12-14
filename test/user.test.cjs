const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { startServer } = require("../lib/server.cjs")

const MARK = { "x-oc-wallpaper": "1" }
let nextPort = 30000

async function fixture() {
  const port = nextPort++
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ocw-user-"))
  const shop = path.join(root, "shop")
  const id = "42"
  fs.mkdirSync(path.join(shop, id), { recursive: true })
  fs.writeFileSync(path.join(shop, id, "project.json"), JSON.stringify({ type: "picture", title: "Тест", file: "pic.png" }))
  fs.writeFileSync(path.join(shop, id, "pic.png"), Buffer.from("png"))
  const configFile = path.join(root, "wallpaper.json")
  const server = await startServer({ configFile, vendorDir: path.join(root, "vendor"), dirs: [shop], portStart: port })
  return { server, configFile }
}

const settings = (url, body) =>
  fetch(`${url}/settings`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: JSON.stringify(body),
  })

test("своя картинка загружается и попадает в список с флагом user", async () => {
  const { server } = await fixture()
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  const res = await fetch(`${server.url}/upload?name=${encodeURIComponent("Мой кот.png")}`, {
    method: "POST",
    headers: { "content-type": "image/png", ...MARK },
    body: bytes,
  })
  assert.equal(res.status, 200)
  const entry = await res.json()
  assert.equal(entry.user, true)
  assert.equal(entry.type, "image")
  assert.equal(entry.title, "Мой кот")
  assert.equal(entry.preview, "image.png")

  const state = await (await fetch(`${server.url}/state`)).json()
  assert.equal(state.list[0].id, entry.id)
  assert.equal(state.list[0].user, true)
  const thumb = await fetch(`${server.url}/thumb/${entry.id}`)
  assert.equal(thumb.status, 200)
  assert.deepEqual(Buffer.from(await thumb.arrayBuffer()), bytes)
  await server.close()
})

test("svg и пустой файл не загружаются", async () => {
  const { server } = await fixture()
  const svg = await fetch(`${server.url}/upload?name=x.svg`, {
    method: "POST",
    headers: { "content-type": "image/svg+xml", ...MARK },
    body: Buffer.from("<svg/>"),
  })
  assert.equal(svg.status, 415)
  const empty = await fetch(`${server.url}/upload?name=x.png`, {
    method: "POST",
    headers: { "content-type": "image/png", ...MARK },
    body: Buffer.alloc(0),
  })
  assert.equal(empty.status, 400)
  await server.close()
})

test("сброс возвращает ползунки к дефолтам, но не трогает текущие обои", async () => {
  const { server } = await fixture()
  await fetch(`${server.url}/select`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: JSON.stringify({ id: "42" }),
  })
  await settings(server.url, { dim: 0.9, glass: { center: 0.1, blur: 30 }, veil: "#301040", rotateSec: 120 })
  const res = await fetch(`${server.url}/reset`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: "{}",
  })
  assert.equal(res.status, 200)
  const state = await (await fetch(`${server.url}/state`)).json()
  assert.equal(state.config.dim, 0.25)
  assert.equal(state.config.glass.center, 0.55)
  assert.equal(state.config.glass.blur, 14)
  assert.equal(state.config.veil, "#040208")
  assert.equal(state.config.rotateSec, 0)
  assert.equal(state.config.current, "42")
  await server.close()
})

test("свои обои удаляются, чужие — нет; удалённые текущие сбрасывают выбор", async () => {
  const { server } = await fixture()
  const upload = await fetch(`${server.url}/upload?name=cat.png`, {
    method: "POST",
    headers: { "content-type": "image/png", ...MARK },
    body: Buffer.from([1, 2, 3]),
  })
  const entry = await upload.json()
  await fetch(`${server.url}/select`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: JSON.stringify({ id: entry.id }),
  })
  const del = await fetch(`${server.url}/delete`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: JSON.stringify({ id: entry.id }),
  })
  assert.equal(del.status, 200)
  const state = await (await fetch(`${server.url}/state`)).json()
  assert.equal(state.list.some((e) => e.id === entry.id), false)
  assert.equal(state.config.current, "")

  const foreign = await fetch(`${server.url}/delete`, {
    method: "POST",
    headers: { "content-type": "application/json", ...MARK },
    body: JSON.stringify({ id: "42" }),
  })
  assert.equal(foreign.status, 404)
  await server.close()
})

test("свои пресеты сохраняются в конфиг", async () => {
  const { server } = await fixture()
  const res = await settings(server.url, { presets: { Ночь: { dim: 0.3, glass: { blur: 20 } } } })
  assert.equal(res.status, 200)
  const state = await (await fetch(`${server.url}/state`)).json()
  assert.equal(state.config.presets["Ночь"].dim, 0.3)
  assert.equal(state.config.presets["Ночь"].glass.blur, 20)
  await server.close()
})
