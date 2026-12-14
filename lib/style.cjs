// Цвет вуали из конфига: только #rrggbb, иначе тёмный дефолт (в CSS не попадёт мусор).
function velRGB(veil) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(veil ?? ""))
  if (!m) return "4, 2, 8"
  const n = parseInt(m[1], 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

// значения из конфига попадают в <style> строкой: мусор и инъекции режем здесь
const num = (v, min, max, fallback) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

function glassCss(config) {
  const RGB = velRGB(config.veil)
  const glass = config.glass || {}
  const base = num(glass.opacity, 0, 1, 0.55)
  const left = num(glass.left, 0, 1, 0.55)
  const center = num(glass.center, 0, 1, 0.55)
  const right = num(glass.right, 0, 1, 0.55)
  const glassBlur = num(glass.blur, 0, 40, 14)
  const blur = num(config.blur, 0, 100, 0)

  const backdrop =
    glassBlur > 0
      ? ` backdrop-filter: blur(${glassBlur}px); -webkit-backdrop-filter: blur(${glassBlur}px);`
      : ""
  const tint = (value) => `rgba(${RGB}, ${value})`

  // Панели приложения красятся не одним классом: сайдбар и шапка — bg-deep,
  // карточка чата и правая панель — bg-base, а часть поверхностей лежит без класса.
  // Слева/Центр/Справа задают прозрачность своей зоны, base — запасной фон окна.
  return [
    "html, body { background: transparent; }",
    `.bg-v2-background-bg-deep,\n.bg-v2-background-bg-base,\n[data-titlebar-tab-action],\n.group\\/composer {${backdrop} }`,
    `.bg-v2-background-bg-deep,\n.bg-v2-background-bg-base { background-color: ${tint(base)} !important; }`,
    `aside .bg-v2-background-bg-deep,\naside [data-titlebar-tab-action] { background-color: ${tint(left)} !important; --tab-base: ${tint(left)} !important; }`,
    // Правая панель лежит внутри main, поэтому правила центра идут раньше правой
    // зоны: при равной специфичности побеждает последнее.
    `main .bg-v2-background-bg-base,\nheader.bg-v2-background-bg-base,\n.group\\/composer { background-color: ${tint(center)} !important; }`,
    // aside.bg-... — сама правая панель носит этот класс; вложенные слои не красим,
    // иначе одна и та же альфа складывается 3–4 раза и колонка темнеет сильнее.
    `aside.bg-v2-background-bg-base { background-color: ${tint(right)} !important; }`,
    `aside.bg-v2-background-bg-base .bg-v2-background-bg-base,\naside.bg-v2-background-bg-base .bg-v2-background-bg-deep,\naside.bg-v2-background-bg-base .session-review-v2-tabs-bar,\naside.bg-v2-background-bg-base .session-review-v2-tabs-bar > div,\naside.bg-v2-background-bg-base [data-titlebar-tab-action] { background-color: transparent !important;${
      glassBlur > 0 ? " backdrop-filter: none !important; -webkit-backdrop-filter: none !important;" : ""
    } }`,
    `aside.bg-v2-background-bg-base .bg-v2-background-bg-base > div:not([class]),\naside.bg-v2-background-bg-base .bg-v2-background-bg-base > div[class=""] { background-color: transparent !important; }`,
    "#root { position: relative; z-index: 1; }",
    ...(config.textShadow === true
      ? ["#root { text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85), 0 0 6px rgba(0, 0, 0, 0.55); }"]
      : []),
    `#oc-wallpaper { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; background: #06040a;${
      blur > 0 ? ` filter: blur(${blur}px);` : ""
    } }`,
  ].join("\n")
}

module.exports = { glassCss }
