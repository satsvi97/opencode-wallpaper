const test = require("node:test")
const assert = require("node:assert")
const { glassCss } = require("../lib/style.cjs")
const { DEFAULTS } = require("../lib/config.cjs")
const { CLIENT_SOURCE } = require("../lib/client.cjs")

test("новые ключи вида есть в дефолтах", () => {
  for (const key of ["brightness", "contrast", "saturation", "opacity", "posX", "posY", "zoom", "audio", "volume", "pauseOnBlur", "rotateSec", "veil"]) {
    assert.ok(key in DEFAULTS, "нет дефолта " + key)
  }
  assert.equal(DEFAULTS.veil, "#040208")
})

test("вуаль красит стекло и затемнение, мусор откатывается на дефолт", () => {
  const css = glassCss({ ...DEFAULTS, veil: "#ff0080", glass: { ...DEFAULTS.glass, center: 0.5 } })
  assert.match(css, /rgba\(255, 0, 128, 0\.5\)/)
  const bad = glassCss({ ...DEFAULTS, veil: "red; } * { display: none }" })
  assert.doesNotMatch(bad, /display: none/)
  assert.match(bad, /rgba\(4, 2, 8, /)
})

test("тень текста включается только по настройке", () => {
  assert.doesNotMatch(glassCss(DEFAULTS), /text-shadow/)
  assert.match(glassCss({ ...DEFAULTS, textShadow: true }), /text-shadow: 0 1px 2px/)
})

test("клиент применяет фильтры, звук и паузу без фокуса", () => {
  assert.match(CLIENT_SOURCE, /function applyLook\(/)
  assert.match(CLIENT_SOURCE, /objectFit = fit === "contain" \? "contain" : fit === "fill" \? "fill" : "cover"/)
  assert.match(CLIENT_SOURCE, /pauseOnBlur/)
  assert.match(CLIENT_SOURCE, /syncVideoAudio/)
})
