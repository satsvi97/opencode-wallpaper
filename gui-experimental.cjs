// Окно плагина обоев: рисование слоя и панель. Файлы, скан и конфиг отдаёт
// HTTP-сервер серверной части (index.js), поэтому здесь нет ни fs, ни сборки.
// Модули окна грузятся только по общим именам: относительный require в бандле
// GUI запрещён загрузчиком OpenCode.
const gui = require("@opencode/plugin/gui")
const { Plugin, Panel, Command } = gui

const PORTS = Array.from({ length: 11 }, (_, i) => 29777 + i)
const POST_HEADERS = { "content-type": "application/json", "x-oc-wallpaper": "1" }
// Сервер поднимается вместе с окном: без повторов фон не появится до перезапуска.
const RETRY_MS = [300, 600, 1200]

const U = {
  text: "#e8e4f5",
  text2: "#c9c3e6",
  muted: "#8f88c8",
  faint: "#6f6a99",
  border: "#2a2340",
  borderOn: "#5a4b8f",
  card: "#191428",
  gold: "#e8c396",
  accent: "#b8b8ff",
}

const TYPES = { video: "Видео", scene: "Сцена", image: "Картинка" }

const warn = (message, err) => console.warn("[wallpaper] " + message + (err && err.message ? ": " + err.message : ""))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const el = (tag, style, text) => {
  const node = document.createElement(tag)
  if (style) Object.assign(node.style, style)
  if (text !== undefined && text !== null) node.textContent = text
  return node
}

const button = (label, title) => {
  const node = el(
    "button",
    {
      background: "transparent",
      border: "1px solid " + U.border,
      color: U.text2,
      borderRadius: "7px",
      padding: "4px 9px",
      fontSize: "10.5px",
      cursor: "pointer",
      fontFamily: "inherit",
    },
    label,
  )
  node.type = "button"
  if (title) node.title = title
  return node
}

// ------------------------------------------------------------------ сервер

let found = null

// Адрес один для панели и команд; клиент окна ищет сервер сам.
async function findBase() {
  if (found) return found
  for (const port of PORTS) {
    const url = "http://127.0.0.1:" + port
    try {
      const res = await fetch(url + "/state", { cache: "no-store" })
      if (!res.ok) continue
      const state = await res.json()
      // Маркер: на этих портах может жить чужой сервер.
      if (state && state.plugin === "oc-wallpaper") return (found = url)
    } catch {
      /* порт закрыт — следующий */
    }
  }
  return null
}

async function call(route, init) {
  const base = await findBase()
  if (!base) throw new Error("сервер плагина не отвечает")
  let res
  try {
    res = await fetch(base + route, init)
  } catch (err) {
    // Сервер переехал на другой порт или упал: следующий вызов ищет заново.
    found = null
    throw err
  }
  if (!res.ok) {
    found = null
    throw new Error(route + ": " + res.status)
  }
  return res
}

const getJson = (route) => call(route, { cache: "no-store" }).then((res) => res.json())

const post = (route, body) =>
  call(route, { method: "POST", headers: POST_HEADERS, body: JSON.stringify(body || {}) })

// ------------------------------------------------------------------ клиент

let clientMounted = false

// Клиент — строка с сервера (/client.js): в окне её неоткуда взять, кроме fetch.
// Внешний <script src> выбран вместо инъекции текста: он уже проверен в этом окне
// (спайк грузил так webwallgl) и не зависит от политики inline-скриптов.
async function mountClient() {
  if (clientMounted) return
  for (let attempt = 0; attempt <= RETRY_MS.length; attempt++) {
    if (attempt) await sleep(RETRY_MS[attempt - 1])
    try {
      const base = await findBase()
      if (!base) continue
      const state = await getJson("/state")
      // Выключено: ни клиента, ни стекла — обычный вид приложения.
      if (state && state.config && state.config.enabled === false) return
      const script = document.createElement("script")
      script.src = base + "/client.js"
      script.onerror = () => warn("клиент не загрузился")
      script.onload = () => {
        clientMounted = true
      }
      document.head.appendChild(script)
      return
    } catch (err) {
      warn("клиент фона: попытка " + (attempt + 1), err)
    }
  }
  warn("клиент фона не подключён: сервер не отвечает")
}

// ------------------------------------------------------------------ общее

let refreshPanel = null

// Один путь после записи настроек: стекло, включение клиента, обновление панели.
function afterSettings(patch) {
  window.dispatchEvent(new Event("oc-wallpaper:refresh"))
  if (patch && patch.enabled === true) mountClient().catch((err) => warn("клиент фона", err))
  if (refreshPanel) refreshPanel()
}

// ------------------------------------------------------------------ панель

function createView() {
  const view = { list: [], config: {}, filter: "all", query: "", note: "", failed: "", tab: "library" }

  const root = el("div", {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px",
    boxSizing: "border-box",
    height: "100%",
    minHeight: "0",
    overflow: "hidden",
    color: U.text,
    fontSize: "11px",
    fontFamily: "inherit",
  })

  const header = el("div", { display: "flex", alignItems: "center", gap: "8px" })
  header.appendChild(
    el("span", { flex: "1", fontSize: "10px", letterSpacing: ".14em", textTransform: "uppercase", color: U.gold }, "Wallpaper"),
  )
  const reload = button("Обновить", "Пересканировать папку воркшопа")
  reload.onclick = () => {
    view.note = ""
    post("/reload", {})
      .then(load)
      .catch((err) => {
        view.note = err.message
        sync()
      })
  }
  header.appendChild(reload)
  const resetButton = button("Сброс", "Вернуть вид и стекло к настройкам по умолчанию")
  resetButton.onclick = () => {
    post("/reset", {})
      .then(() => {
        afterSettings(null)
        return load()
      })
      .catch((err) => {
        view.note = "сброс не удался: " + err.message
        sync()
      })
  }
  header.appendChild(resetButton)
  root.appendChild(header)

  const tabs = el("div", { display: "flex", gap: "4px" })
  root.appendChild(tabs)

  const body = el("div", {
    flex: "1",
    minHeight: "0",
    overflowY: "auto",
    overflowX: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    margin: "0 -4px",
    padding: "0 4px",
  })
  root.appendChild(body)

  const status = el("div", { fontSize: "10px", color: U.faint, lineHeight: "1.5" })
  root.appendChild(status)

  const panels = {}
  const tabNodes = {}
  function makeTab(id, label) {
    const page = el("div", { display: "flex", flexDirection: "column", gap: "8px" })
    panels[id] = page
    body.appendChild(page)
    const node = button(label)
    node.onclick = () => {
      view.tab = id
      for (const key of Object.keys(panels)) panels[key].style.display = key === id ? "flex" : "none"
      syncTabs()
    }
    tabNodes[id] = node
    tabs.appendChild(node)
    return page
  }
  const libraryPage = makeTab("library", "Обои")
  const lookPage = makeTab("look", "Вид")
  const glassPage = makeTab("glass", "Стекло")

  function syncTabs() {
    for (const [id, node] of Object.entries(tabNodes)) {
      const active = view.tab === id
      node.style.borderColor = active ? U.borderOn : U.border
      node.style.color = active ? U.gold : U.text2
    }
  }

  function section(parent, title) {
    const box = el("div", {
      display: "flex",
      flexDirection: "column",
      gap: "6px",
      padding: "8px",
      border: "1px solid " + U.border,
      borderRadius: "8px",
      background: "rgba(13, 9, 20, 0.45)",
    })
    box.appendChild(el("div", { fontSize: "9.5px", letterSpacing: ".08em", textTransform: "uppercase", color: U.gold }, title))
    parent.appendChild(box)
    return box
  }

  // ------------------------------------------------------------ обои
  const filters = el("div", { display: "flex", gap: "5px", flexWrap: "wrap" })
  const filterButtons = new Map()
  for (const [id, label] of [["all", "Все"], ["user", "Мои"], ["video", "Видео"], ["scene", "Сцены"], ["image", "Картинки"]]) {
    const node = button(label)
    node.onclick = () => {
      view.filter = id
      render()
    }
    filterButtons.set(id, node)
    filters.appendChild(node)
  }
  libraryPage.appendChild(filters)

  // Свои картинки: файл уходит на сервер байтами, тот кладёт его в отдельную папку.
  const uploadRow = el("div", { display: "flex", alignItems: "center", gap: "8px" })
  const upload = button("Загрузить свои", "Добавить свою картинку в раздел «Мои»")
  const uploadInput = document.createElement("input")
  uploadInput.type = "file"
  uploadInput.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif"
  uploadInput.multiple = true
  uploadInput.style.display = "none"
  upload.onclick = () => uploadInput.click()
  uploadInput.onchange = () => {
    const files = Array.from(uploadInput.files || [])
    uploadInput.value = ""
    if (!files.length) return
    view.note = "загружаю…"
    sync()
    upload.disabled = true
    ;(async () => {
      let uploadError = ""
      try {
        for (const file of files) {
          const res = await call("/upload?name=" + encodeURIComponent(file.name), {
            method: "POST",
            headers: { "content-type": file.type || "application/octet-stream", "x-oc-wallpaper": "1" },
            body: file,
          })
          if (!res.ok) throw new Error("загрузка " + file.name + ": " + res.status)
        }
        view.filter = "user"
      } catch (err) {
        uploadError = err.message
      }
      upload.disabled = false
      await load()
      if (uploadError) {
        view.note = uploadError
        sync()
      }
    })()
  }
  uploadRow.appendChild(upload)
  uploadRow.appendChild(uploadInput)
  const uploadHint = el("span", { fontSize: "9px", color: U.faint }, "PNG, JPG, WebP, GIF, BMP, AVIF")
  uploadRow.appendChild(uploadHint)
  libraryPage.appendChild(uploadRow)

  const search = document.createElement("input")
  search.type = "search"
  search.placeholder = "Поиск по названию…"
  Object.assign(search.style, {
    background: "#0d0914",
    border: "1px solid " + U.border,
    borderRadius: "6px",
    padding: "6px 9px",
    color: U.text,
    fontSize: "11px",
    fontFamily: "inherit",
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
  })
  search.oninput = () => {
    view.query = search.value.trim().toLowerCase()
    render()
  }
  libraryPage.appendChild(search)

  const grid = el("div", { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", alignContent: "start" })
  libraryPage.appendChild(grid)

  // ------------------------------------------------------------ сохранение
  const controls = []
  let pending = null
  let saveTimer = 0

  function save(patch, after) {
    const prevGlass = pending && pending.glass
    pending = Object.assign({}, pending, patch)
    if (patch && patch.glass) pending.glass = Object.assign({}, prevGlass || {}, patch.glass)
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      const patchBody = pending
      pending = null
      post("/settings", patchBody)
        .then(() => {
          view.note = ""
          afterSettings(patchBody)
          if (typeof after === "function") after()
        })
        .catch((err) => {
          view.note = "настройки не сохранились: " + err.message
          sync()
        })
    }, 150)
  }

  function slider(parent, label, onInput, format) {
    const row = el("div", { display: "flex", alignItems: "center", gap: "8px" })
    row.appendChild(el("span", { width: "86px", flexShrink: "0", fontSize: "10px", color: U.text2 }, label))
    const input = document.createElement("input")
    input.type = "range"
    input.min = "0"
    input.max = "1"
    input.step = "0.01"
    input.value = "0"
    Object.assign(input.style, { flex: "1", accentColor: U.accent, height: "14px" })
    const out = el("span", { width: "42px", textAlign: "right", fontSize: "9px", color: U.muted }, format(0))
    input.oninput = () => {
      const value = Number(input.value)
      out.textContent = format(value)
      onInput(value)
    }
    row.appendChild(input)
    row.appendChild(out)
    parent.appendChild(row)
    const control = {
      input,
      out,
      set(value) {
        input.value = String(value)
        out.textContent = format(value)
      },
    }
    return control
  }

  const clamp01 = (value) => Math.min(1, Math.max(0, value))
  const num = (value, fallback) => (typeof value === "number" && Number.isFinite(value) ? value : fallback)
  const pct = (value) => Math.round(value * 100) + "%"

  // Ползунок 0..1 → поле конфига; bind возвращает положение ползунка из конфига.
  function configSlider(parent, label, get, set, format) {
    const control = slider(parent, label, (value) => save(set(value)), format)
    controls.push(() => control.set(get(view.config)))
    return control
  }

  // Ряд кнопок-таблеток: активная подсвечивается, выбор пишется в конфиг.
  function choiceRow(parent, options, get, set) {
    const row = el("div", { display: "flex", gap: "4px", flexWrap: "wrap" })
    const nodes = new Map()
    for (const [value, label] of options) {
      const node = button(label)
      node.onclick = () => {
        save(set(value))
      }
      nodes.set(String(value), node)
      row.appendChild(node)
    }
    parent.appendChild(row)
    controls.push(() => {
      const active = String(get(view.config))
      for (const [key, node] of nodes) {
        const on = key === active
        node.style.borderColor = on ? U.borderOn : U.border
        node.style.color = on ? U.gold : U.text2
      }
    })
    return row
  }

  function checkRow(parent, label, hint, key) {
    const row = el("label", { display: "flex", alignItems: "center", gap: "7px", cursor: "pointer", fontSize: "10px", color: U.text2 })
    const input = document.createElement("input")
    input.type = "checkbox"
    input.style.accentColor = U.accent
    input.onchange = () => save({ [key]: input.checked })
    row.appendChild(input)
    const text = el("span", { display: "flex", flexDirection: "column", gap: "1px" }, label)
    if (hint) text.appendChild(el("span", { fontSize: "9px", color: U.faint }, hint))
    row.appendChild(text)
    parent.appendChild(row)
    controls.push(() => {
      input.checked = Boolean(view.config[key])
    })
    return input
  }

  // ------------------------------------------------------------ вид
  const filtersBox = section(lookPage, "Картинка")
  configSlider(
    filtersBox,
    "Размытие",
    (c) => clamp01(num(c.blur, 0) / 100),
    (v) => ({ blur: Math.round(v * 100) }),
    (v) => Math.round(v * 100) + "px",
  )
  configSlider(
    filtersBox,
    "Яркость",
    (c) => clamp01(num(c.brightness, 100) / 200),
    (v) => ({ brightness: Math.round(v * 200) }),
    (v) => Math.round(v * 200) + "%",
  )
  configSlider(
    filtersBox,
    "Контраст",
    (c) => clamp01(num(c.contrast, 100) / 200),
    (v) => ({ contrast: Math.round(v * 200) }),
    (v) => Math.round(v * 200) + "%",
  )
  configSlider(
    filtersBox,
    "Насыщенность",
    (c) => clamp01(num(c.saturation, 100) / 200),
    (v) => ({ saturation: Math.round(v * 200) }),
    (v) => Math.round(v * 200) + "%",
  )

  const frameBox = section(lookPage, "Кадрирование")
  const fitRow = el("div", { display: "flex", flexDirection: "column", gap: "4px" })
  fitRow.appendChild(el("span", { fontSize: "10px", color: U.text2 }, "Вписать"))
  frameBox.appendChild(fitRow)
  choiceRow(
    fitRow,
    [
      ["cover", "Заполнить"],
      ["contain", "Вписать"],
      ["fill", "Растянуть"],
    ],
    (c) => c.fit || "cover",
    (v) => ({ fit: v }),
  )
  configSlider(
    frameBox,
    "Сдвиг X",
    (c) => clamp01(num(c.posX, 50) / 100),
    (v) => ({ posX: Math.round(v * 100) }),
    pct,
  )
  configSlider(
    frameBox,
    "Сдвиг Y",
    (c) => clamp01(num(c.posY, 50) / 100),
    (v) => ({ posY: Math.round(v * 100) }),
    pct,
  )
  configSlider(
    frameBox,
    "Зум",
    (c) => clamp01((num(c.zoom, 100) - 100) / 100),
    (v) => ({ zoom: Math.round(100 + v * 100) }),
    (v) => Math.round(100 + v * 100) + "%",
  )

  const backdropBox = section(lookPage, "Фон")
  configSlider(
    backdropBox,
    "Обои",
    (c) => clamp01(num(c.opacity, 1)),
    (v) => ({ opacity: v }),
    pct,
  )
  configSlider(
    backdropBox,
    "Затемнение",
    (c) => clamp01(num(c.dim, 0.25)),
    (v) => ({ dim: v }),
    pct,
  )

  const powerBox = section(lookPage, "Воспроизведение")
  const fpsRow = el("div", { display: "flex", flexDirection: "column", gap: "4px" })
  fpsRow.appendChild(el("span", { fontSize: "10px", color: U.text2 }, "FPS сцены"))
  powerBox.appendChild(fpsRow)
  choiceRow(
    fpsRow,
    [
      [15, "15"],
      [30, "30"],
      [60, "60"],
    ],
    (c) => num(c.fps, 30),
    (v) => ({ fps: v }),
  )
  const rotateRow = el("div", { display: "flex", flexDirection: "column", gap: "4px" })
  rotateRow.appendChild(el("span", { fontSize: "10px", color: U.text2 }, "Смена обоев"))
  powerBox.appendChild(rotateRow)
  choiceRow(
    rotateRow,
    [
      [0, "Выкл"],
      [30, "30 с"],
      [60, "1 мин"],
      [300, "5 мин"],
      [900, "15 мин"],
    ],
    (c) => num(c.rotateSec, 0),
    (v) => ({ rotateSec: v }),
  )
  checkRow(powerBox, "Пауза без фокуса", "Останавливать, когда окно неактивно", "pauseOnBlur")
  checkRow(powerBox, "Звук обоев", "Для видео: звук и громкость", "audio")
  configSlider(
    powerBox,
    "Громкость",
    (c) => clamp01(num(c.volume, 50) / 100),
    (v) => ({ volume: Math.round(v * 100) }),
    pct,
  )

  // ------------------------------------------------------------ стекло
  const presetsBox = section(glassPage, "Пресеты")
  const presetsRow = el("div", { display: "flex", gap: "4px", flexWrap: "wrap" })
  presetsBox.appendChild(presetsRow)
  const PRESETS = [
    ["Мягкое", { dim: 0.25, glass: { blur: 14, left: 0.55, center: 0.55, right: 0.55 } }],
    ["Мороз", { dim: 0.2, glass: { blur: 26, left: 0.35, center: 0.35, right: 0.35 } }],
    ["Ночь", { dim: 0.45, glass: { blur: 10, left: 0.7, center: 0.7, right: 0.7 } }],
    ["Светлые обои", { dim: 0.3, glass: { blur: 18, left: 0.65, center: 0.65, right: 0.65 } }],
    ["Яркое", { dim: 0.08, glass: { blur: 6, left: 0.15, center: 0.15, right: 0.15 } }],
  ]
  for (const [label, patch] of PRESETS) {
    const node = button(label)
    node.onclick = () => save(patch)
    presetsRow.appendChild(node)
  }

  // Свои пресеты: снимок текущих настроек вида и стекла живёт в конфиге.
  const presetSaveRow = el("div", { display: "flex", alignItems: "center", gap: "4px" })
  const presetName = document.createElement("input")
  presetName.type = "text"
  presetName.placeholder = "Название пресета"
  Object.assign(presetName.style, {
    flex: "1",
    minWidth: "0",
    background: "#0d0914",
    border: "1px solid " + U.border,
    borderRadius: "6px",
    padding: "4px 7px",
    color: U.text,
    fontSize: "10px",
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
  })
  const presetSave = button("Сохранить текущие", "Запомнить текущие вид и стекло как свой пресет")
  presetSave.onclick = () => {
    const name = (presetName.value || "").trim().slice(0, 40) || "Мой пресет"
    const cfg = view.config
    const snapshot = {
      dim: cfg.dim,
      blur: cfg.blur,
      brightness: cfg.brightness,
      contrast: cfg.contrast,
      saturation: cfg.saturation,
      opacity: cfg.opacity,
      posX: cfg.posX,
      posY: cfg.posY,
      zoom: cfg.zoom,
      veil: cfg.veil,
      glass: Object.assign({}, cfg.glass),
    }
    const presets = Object.assign({}, cfg.presets || {}, { [name]: snapshot })
    save({ presets }, () => load())
    presetName.value = ""
  }
  presetSaveRow.appendChild(presetName)
  presetSaveRow.appendChild(presetSave)
  presetsBox.appendChild(presetSaveRow)
  const customPresetsRow = el("div", { display: "flex", gap: "4px", flexWrap: "wrap" })
  presetsBox.appendChild(customPresetsRow)

  function renderCustomPresets() {
    customPresetsRow.replaceChildren()
    const presets = view.config.presets && typeof view.config.presets === "object" ? view.config.presets : {}
    for (const [name, snapshot] of Object.entries(presets)) {
      if (!snapshot || typeof snapshot !== "object") continue
      const wrap = el("span", { display: "inline-flex", alignItems: "center", gap: "2px" })
      const applyNode = button(name, "Применить пресет «" + name + "»")
      applyNode.onclick = () => save(snapshot)
      const removeNode = button("×", "Удалить пресет")
      removeNode.style.padding = "4px 6px"
      removeNode.onclick = () => {
        const next = Object.assign({}, view.config.presets || {})
        delete next[name]
        save({ presets: next }, () => load())
      }
      wrap.appendChild(applyNode)
      wrap.appendChild(removeNode)
      customPresetsRow.appendChild(wrap)
    }
  }

  const glassBox = section(glassPage, "Стекло")
  configSlider(
    glassBox,
    "Стекло",
    (c) => clamp01(num(c.glass && c.glass.blur, 14) / 40),
    (v) => ({ glass: { blur: Math.round(v * 40) } }),
    (v) => Math.round(v * 40) + "px",
  )
  configSlider(
    glassBox,
    "Слева",
    (c) => clamp01(num(c.glass && c.glass.left, 0.55)),
    (v) => ({ glass: { left: v } }),
    pct,
  )
  configSlider(
    glassBox,
    "Центр",
    (c) => clamp01(num(c.glass && c.glass.center, 0.55)),
    (v) => ({ glass: { center: v } }),
    pct,
  )
  configSlider(
    glassBox,
    "Справа",
    (c) => clamp01(num(c.glass && c.glass.right, 0.55)),
    (v) => ({ glass: { right: v } }),
    pct,
  )
  configSlider(
    glassBox,
    "Затемнение",
    (c) => clamp01(num(c.dim, 0.25)),
    (v) => ({ dim: v }),
    pct,
  )

  const veilRow = el("label", { display: "flex", alignItems: "center", gap: "8px", fontSize: "10px", color: U.text2, cursor: "pointer" })
  veilRow.appendChild(el("span", { width: "86px", flexShrink: "0" }, "Цвет вуали"))
  const veilInput = document.createElement("input")
  veilInput.type = "color"
  Object.assign(veilInput.style, {
    width: "34px",
    height: "20px",
    padding: "0",
    border: "1px solid " + U.border,
    borderRadius: "5px",
    background: "transparent",
    cursor: "pointer",
  })
  veilInput.oninput = () => save({ veil: veilInput.value })
  veilRow.appendChild(veilInput)
  glassBox.appendChild(veilRow)
  controls.push(() => {
    const value = typeof view.config.veil === "string" ? view.config.veil : "#040208"
    if (/^#[0-9a-fA-F]{6}$/.test(value)) veilInput.value = value
  })

  const readBox = section(glassPage, "Читаемость")
  checkRow(readBox, "Тень текста", "Тёмный контур под буквами поверх обоев", "textShadow")

  // ------------------------------------------------------------ обои: карточки
  const visible = () => {
    const query = view.query
    return view.list.filter((entry) => {
      if (view.filter === "user") {
        if (!entry.user) return false
      } else if (view.filter !== "all" && entry.type !== view.filter) return false
      if (!query) return true
      return String(entry.title || entry.id).toLowerCase().includes(query)
    })
  }

  const reason = (entry) => (entry.tooBig ? "файл больше 250 МБ" : "битая запись: " + entry.error)

  function select(entry) {
    if (entry.error || entry.tooBig) {
      // Битые обои не выбираем: причина в статусной строке.
      view.note = (entry.title || entry.id) + " — " + reason(entry)
      sync()
      return
    }
    post("/select", { id: entry.id })
      .then(load)
      .catch((err) => {
        view.note = err.message
        sync()
      })
  }

  function card(entry) {
    const broken = Boolean(entry.error || entry.tooBig)
    const current = entry.id === view.config.current
    const title = entry.title || entry.id
    const box = el("button", {
      display: "flex",
      flexDirection: "column",
      gap: "4px",
      padding: "6px",
      border: "1px solid " + (current ? U.borderOn : U.border),
      borderRadius: "8px",
      background: current ? "#1f1830" : U.card,
      cursor: "pointer",
      opacity: broken ? "0.45" : "1",
      font: "inherit",
      color: "inherit",
      textAlign: "left",
      width: "100%",
      boxSizing: "border-box",
    })
    box.type = "button"
    box.title = broken ? reason(entry) : title

    if (entry.preview && found) {
      const img = document.createElement("img")
      img.src = found + "/thumb/" + encodeURIComponent(entry.id)
      img.alt = title
      img.draggable = false
      img.loading = "lazy"
      Object.assign(img.style, {
        width: "100%",
        aspectRatio: "16 / 10",
        objectFit: "cover",
        borderRadius: "5px",
        background: "#0d0914",
        display: "block",
      })
      box.appendChild(img)
    } else {
      box.appendChild(el("div", { width: "100%", aspectRatio: "16 / 10", borderRadius: "5px", background: "#0d0914" }))
    }

    box.appendChild(
      el(
        "div",
        {
          fontSize: "10.5px",
          lineHeight: "1.3",
          color: broken ? U.faint : U.text2,
          overflow: "hidden",
          display: "-webkit-box",
          WebkitLineClamp: "2",
          WebkitBoxOrient: "vertical",
        },
        title,
      ),
    )
    const size = typeof entry.sizeMB === "number" && entry.sizeMB > 0 ? " · " + entry.sizeMB + " МБ" : ""
    box.appendChild(el("div", { fontSize: "9px", color: U.faint }, (TYPES[entry.type] || entry.type) + size))
    box.onclick = () => select(entry)
    if (!entry.user) return box

    const wrap = el("div", { position: "relative", display: "flex" })
    wrap.appendChild(box)
    const remove = el(
      "button",
      {
        position: "absolute",
        top: "10px",
        right: "10px",
        width: "20px",
        height: "20px",
        padding: "0",
        border: "1px solid " + U.border,
        borderRadius: "50%",
        background: "rgba(13, 9, 20, 0.85)",
        color: U.text2,
        fontSize: "12px",
        lineHeight: "1",
        cursor: "pointer",
      },
      "×",
    )
    remove.type = "button"
    remove.title = "Удалить из «Моих»"
    remove.onclick = (event) => {
      event.stopPropagation()
      post("/delete", { id: entry.id })
        .then(load)
        .catch((err) => {
          view.note = "не удалось удалить: " + err.message
          sync()
        })
    }
    wrap.appendChild(remove)
    return wrap
  }

  function sync() {
    for (const [id, node] of filterButtons) {
      const active = id === view.filter
      node.style.borderColor = active ? U.borderOn : U.border
      node.style.color = active ? U.gold : U.text2
    }

    const shown = visible()
    const current = view.list.find((entry) => entry.id === view.config.current)
    const parts = ["Найдено: " + view.list.length]
    if (shown.length !== view.list.length) parts.push("показано: " + shown.length)
    parts.push(current ? "сейчас: " + (TYPES[current.type] || current.type) + " — " + (current.title || current.id) : "обои не выбраны")
    if (view.config.enabled === false) parts.push("обои выключены")
    status.textContent = view.note ? parts.join(" · ") + " — " + view.note : parts.join(" · ")
    status.style.color = view.note ? U.gold : U.faint
  }

  function render() {
    grid.replaceChildren()
    if (view.failed) {
      // Сервер упал — это не «нет обоев»: показываем причину, а не совет про папку.
      grid.appendChild(
        el(
          "div",
          { gridColumn: "1 / -1", fontSize: "10px", color: U.gold, lineHeight: "1.6", padding: "8px 0" },
          "Сервер обоев не отвечает. Смотри журнал [wallpaper] и перезапусти OpenCode.",
        ),
      )
      grid.appendChild(
        el("div", { gridColumn: "1 / -1", fontSize: "9.5px", color: U.muted, wordBreak: "break-all" }, view.failed),
      )
    } else if (!view.list.length) {
      const workshop = view.config.workshop || "путь не задан"
      grid.appendChild(
        el(
          "div",
          { gridColumn: "1 / -1", fontSize: "10px", color: U.faint, lineHeight: "1.6", padding: "8px 0" },
          "Обои не найдены. Проверь папку воркшопа в wallpaper.json",
        ),
      )
      grid.appendChild(
        el("div", { gridColumn: "1 / -1", fontSize: "9.5px", color: U.muted, wordBreak: "break-all" }, workshop),
      )
    } else {
      const shown = visible()
      if (!shown.length) {
        grid.appendChild(
          el("div", { gridColumn: "1 / -1", fontSize: "10px", color: U.faint }, "Под этот фильтр ничего нет."),
        )
      }
      for (const entry of shown) grid.appendChild(card(entry))
    }
    sync()
  }

  function load() {
    return getJson("/state")
      .then((state) => {
        view.list = Array.isArray(state.list) ? state.list : []
        view.config = state.config || {}
        view.note = ""
        view.failed = ""
        for (const syncControl of controls) syncControl()
        renderCustomPresets()
        render()
      })
      .catch((err) => {
        view.failed = err.message
        render()
      })
  }

  // Команды из палитры меняют конфиг мимо панели: они зовут этот же перечитыватель.
  refreshPanel = () => load()

  for (const key of Object.keys(panels)) panels[key].style.display = key === view.tab ? "flex" : "none"
  syncTabs()
  render()
  load()
  return root
}

// ------------------------------------------------------------------ команды

async function nextWallpaper() {
  const state = await getJson("/state")
  const list = (state.list || []).filter((entry) => !entry.error && !entry.tooBig)
  if (!list.length) return warn("нечего включать: список пуст")
  const index = list.findIndex((entry) => entry.id === state.config.current)
  const target = list[(index + 1) % list.length]
  await post("/select", { id: target.id })
  afterSettings(null)
}

async function toggleEnabled() {
  const state = await getJson("/state")
  const enabled = state.config.enabled === false
  await post("/settings", { enabled })
  afterSettings({ enabled })
}

// ------------------------------------------------------------------ плагин

module.exports.default = Plugin.define({
  setup(ctx) {
    // Electron main: окна нет, рисовать нечего. Сервер поднимает index.js.
    if (typeof document === "undefined") return

    mountClient().catch((err) => warn("клиент фона", err))

    const tab = {
      id: "wallpaper",
      get title() {
        return "Wallpaper"
      },
      pinned: true,
      closable: false,
    }

    ctx.add(Panel, {
      id: "wallpaper",
      region: "side",
      width: 340,
      list: () => [tab],
      render: () => createView(),
    })

    const fail = (err) => warn("команда", err)

    ctx.add(Command, () => ({
      id: "wallpaper-open",
      title: "Wallpaper: открыть панель",
      keywords: "wallpaper обои фон",
      section: "navigation",
      run: () => {
        const session = ctx.sessions.current()
        if (session) ctx.layout.open(ctx.id + ":wallpaper", session)
      },
    }))

    ctx.add(Command, () => ({
      id: "wallpaper-next",
      title: "Wallpaper: следующая",
      keywords: "wallpaper обои следующий фон",
      section: "navigation",
      run: () => nextWallpaper().catch(fail),
    }))

    ctx.add(Command, () => ({
      id: "wallpaper-pause",
      title: "Wallpaper: выключить/включить",
      keywords: "wallpaper обои выключить включить пауза фон",
      section: "navigation",
      run: () => toggleEnabled().catch(fail),
    }))
  },
})
