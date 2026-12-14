const test = require("node:test")
const assert = require("node:assert")

const HELPERS = require.resolve("../lib/serve-once.cjs")

// Как OpenCode: у каждого рабочего пространства свой модульный инстанс плагина.
function loadAgain() {
  delete require.cache[HELPERS]
  return require(HELPERS)
}

function withFreshState(fn) {
  const saved = globalThis.__ocWallpaper
  delete globalThis.__ocWallpaper
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (saved === undefined) delete globalThis.__ocWallpaper
      else globalThis.__ocWallpaper = saved
    })
}

function fakeServer() {
  const server = { url: "http://127.0.0.1:1", closed: 0, close: async () => void (server.closed += 1) }
  return server
}

test("два модульных инстанса поднимают один сервер и берут один порт", () =>
  withFreshState(async () => {
    const first = loadAgain()
    const second = loadAgain()
    assert.notEqual(first, second, "нужны разные модульные инстансы")

    const started = []
    const start = async () => {
      const server = fakeServer()
      started.push(server)
      return server
    }

    const a = await first.serveOnce(first.stateOf(), start)
    const b = await second.serveOnce(second.stateOf(), start)
    assert.equal(a, b)
    assert.equal(started.length, 1)
    assert.equal(globalThis.__ocWallpaper.instance, a)
    assert.deepEqual(Object.keys(globalThis).filter((key) => key === "__ocWallpaper"), ["__ocWallpaper"])
  }))

test("параллельные запуски ждут один и тот же старт", () =>
  withFreshState(async () => {
    const { serveOnce, stateOf } = loadAgain()
    let starts = 0
    const start = async () => {
      starts++
      await new Promise((resolve) => setTimeout(resolve, 10))
      return fakeServer()
    }
    const list = await Promise.all([serveOnce(stateOf(), start), serveOnce(stateOf(), start), serveOnce(stateOf(), start)])
    assert.equal(starts, 1)
    assert.equal(new Set(list).size, 1)
  }))

test("неудачный старт не блокирует следующую попытку", () =>
  withFreshState(async () => {
    const { serveOnce, stateOf } = loadAgain()
    const state = stateOf()
    await assert.rejects(serveOnce(state, async () => Promise.reject(new Error("boom"))), /boom/)
    const server = await serveOnce(state, async () => fakeServer())
    assert.equal(state.instance, server)
    assert.equal(state.starting, null)
  }))

test("поздний unload старого setup не гасит живой сервер", () =>
  withFreshState(async () => {
    const { claim, release, serveOnce, stateOf } = loadAgain()
    const state = stateOf()
    const oldMine = claim(state)
    const server = await serveOnce(state, async () => fakeServer())
    const freshMine = claim(state)

    await release(state, server, oldMine)
    assert.equal(server.closed, 0, "сервер должен жить: его переиспользовал новый setup")
    assert.equal(state.instance, server)

    await release(state, server, freshMine)
    assert.equal(server.closed, 1)
    assert.equal(state.instance, null)
  }))
