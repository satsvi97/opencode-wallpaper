const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { DEFAULTS, readConfig, writeConfig } = require("../lib/config.cjs")

test("readConfig создаёт файл с дефолтами", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ocw-")), "wallpaper.json")
  const config = readConfig(file)
  assert.equal(config.enabled, true)
  assert.equal(config.fit, "cover")
  assert.equal(config.fps, 30)
  assert.equal(config.glass.blur, 14)
  assert.match(config.workshop, /431960$/)
  assert.ok(fs.existsSync(file))
})

test("writeConfig сливает частичный патч и не теряет вложенные ключи", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ocw-")), "wallpaper.json")
  readConfig(file)
  const config = writeConfig(file, { current: "1599916779", glass: { opacity: 0.4 } })
  assert.equal(config.current, "1599916779")
  assert.equal(config.glass.opacity, 0.4)
  assert.equal(config.glass.blur, 14)
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).current, "1599916779")
})

test("readConfig чинит битый json", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ocw-")), "wallpaper.json")
  fs.writeFileSync(file, "{ не json")
  assert.equal(readConfig(file).enabled, DEFAULTS.enabled)
})
test("������� ���������� ������� �� �����", () => {
  assert.equal(DEFAULTS.glass.left, 0.55)
  assert.equal(DEFAULTS.glass.center, 0.55)
  assert.equal(DEFAULTS.glass.right, 0.55)
})
