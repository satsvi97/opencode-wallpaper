const test = require("node:test")
const assert = require("node:assert")
const { glassCss } = require("../lib/style.cjs")
const { DEFAULTS } = require("../lib/config.cjs")

test("задевает токены фона и зоны панелей", () => {
  const css = glassCss(DEFAULTS)
  assert.match(css, /\.bg-v2-background-bg-deep/)
  assert.match(css, /\.bg-v2-background-bg-base/)
  assert.match(css, /aside \.bg-v2-background-bg-deep/)
  assert.match(css, /--tab-base:/)
  assert.match(css, /\.session-review-v2-tabs-bar/)
})

test("слева, центр и справа задают прозрачность своих зон", () => {
  const css = glassCss({ ...DEFAULTS, glass: { opacity: 0.4, blur: 23, left: 0.11, center: 0.22, right: 0.33 } })
  assert.match(css, /aside\.bg-v2-background-bg-base[\s\S]*rgba\(4, 2, 8, 0\.33\)/)
  assert.match(css, /rgba\(4, 2, 8, 0\.4\)/)
  assert.match(css, /rgba\(4, 2, 8, 0\.11\)/)
  assert.match(css, /rgba\(4, 2, 8, 0\.22\)/)
  assert.match(css, /rgba\(4, 2, 8, 0\.33\)/)
  assert.match(css, /blur\(23px\)/)
})

test("правая зона перебивает центр, хотя правая панель лежит внутри main", () => {
  const css = glassCss({ ...DEFAULTS, glass: { opacity: 0.4, blur: 14, left: 0.11, center: 0.22, right: 0.33 } })
  const center = css.indexOf("rgba(4, 2, 8, 0.22)")
  const right = css.indexOf("rgba(4, 2, 8, 0.33)")
  assert.ok(center >= 0 && right > center, "правило правой зоны должно идти после правила central")
})

test("подставляет прозрачность и блюр из настроек", () => {
  const css = glassCss({ ...DEFAULTS, glass: { opacity: 0.4, blur: 20 }, dim: 0.5, blur: 8 })
  assert.match(css, /rgba\(4, 2, 8, 0\.4\)/)
  assert.match(css, /blur\(20px\)/)
  assert.match(css, /blur\(8px\)/)
})

test("затемнением владеет клиент, а не CSS", () => {
  const css = glassCss({ ...DEFAULTS, dim: 0.5 })
  assert.doesNotMatch(css, /#oc-wallpaper-dim/)
  assert.doesNotMatch(css, /rgba\(4, 2, 8, 0\.5\)/)
})

test("нулевой блюр не генерирует backdrop-filter", () => {
  const css = glassCss({ ...DEFAULTS, blur: 0, glass: { opacity: 0.5, blur: 0 } })
  assert.doesNotMatch(css, /backdrop-filter/)
})

test("нечисловые значения из конфига откатываются на дефолты", () => {
  const css = glassCss({ ...DEFAULTS, glass: { opacity: "abc", blur: -5 }, dim: null, blur: "x" })
  assert.match(css, /rgba\(4, 2, 8, 0\.55\)/)
  assert.doesNotMatch(css, /rgba\(4, 2, 8, 0\.25\)/)
  assert.doesNotMatch(css, /NaN|abc|null/)
})

test("строка в opacity не ломает CSS-инъекцией", () => {
  const css = glassCss({ ...DEFAULTS, glass: { opacity: "0.5); } * { display: none }", blur: 14 } })
  assert.doesNotMatch(css, /display: none/)
  assert.match(css, /rgba\(4, 2, 8, 0\.55\)/)
})

test("z-index и pointer-events на месте", () => {
  const css = glassCss(DEFAULTS)
  assert.match(css, /#root \{[^}]*z-index: 1/)
  assert.match(css, /#oc-wallpaper \{[^}]*pointer-events: none/)
})
