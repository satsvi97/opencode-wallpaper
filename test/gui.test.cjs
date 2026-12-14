const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const path = require("node:path")

// Панель и команды живут в окне: под node --test их не поднять. Здесь только
// инварианты исходника — те места, которые ломаются тихо, без ошибки.
const source = fs.readFileSync(path.join(__dirname, "..", "gui-experimental.cjs"), "utf8")

const between = (from, to) => {
  const start = source.indexOf(from)
  assert.ok(start >= 0, "нет фрагмента " + from)
  const end = source.indexOf(to, start)
  assert.ok(end > start, "нет фрагмента " + to)
  return source.slice(start, end)
}

test("кэш адреса сбрасывается в обеих ветках ошибки call()", () => {
  // Иначе сервер, переехавший на другой порт, оставляет панель и команды мёртвыми.
  const call = between("async function call(", "const getJson")
  assert.match(call, /catch/)
  assert.equal(call.match(/found = null/g)?.length, 2)
})

test("ползунки пишут один общий патч, а не отменяют друг друга", () => {
  const save = between("function save(patch", "function slider(")
  assert.match(save, /pending = Object\.assign\(\{\}, pending, patch\)/)
  // Один таймер на оба ползунка и один POST на срабатывание.
  assert.equal(save.match(/setTimeout\(/g)?.length, 1)
  assert.equal(save.match(/post\("\/settings"/g)?.length, 1)
  assert.match(save, /\}, 150\)/)
})
