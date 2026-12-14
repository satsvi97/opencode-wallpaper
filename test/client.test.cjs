const test = require("node:test")
const assert = require("node:assert")
const { pickRenderer, portRange, CLIENT_SOURCE } = require("../lib/client.cjs")

test("тип фона определяет рендерер", () => {
  assert.equal(pickRenderer("scene"), "scene")
  assert.equal(pickRenderer("video"), "video")
  assert.equal(pickRenderer("image"), "image")
  assert.equal(pickRenderer("web"), null)
})

test("перебор портов покрывает диапазон", () => {
  assert.deepEqual(portRange(29777, 3), [29777, 29778, 29779])
})

test("исходник клиента — непустая строка без импортов", () => {
  assert.ok(CLIENT_SOURCE.length > 500)
  assert.doesNotMatch(CLIENT_SOURCE, /^\s*import\s/m)
})

test("клиент проверяет маркер сервера и гасит старый фон", () => {
  assert.match(CLIENT_SOURCE, /plugin === "oc-wallpaper"/)
  assert.match(CLIENT_SOURCE, /\bdispose\b/)
  assert.match(CLIENT_SOURCE, /scripts:/)
  assert.match(CLIENT_SOURCE, /\.pause\(\)/)
})

test("клиент не ходит POST-ом", () => {
  assert.doesNotMatch(CLIENT_SOURCE, /method:\s*["']POST["']/i)
  assert.doesNotMatch(CLIENT_SOURCE, /POST/)
})

test("затемнение не входит в подпись перемонтирования", () => {
  assert.match(CLIENT_SOURCE, /applyDim\(config\)/)
  const signature = /function signatureOf[\s\S]*?\n    \}/.exec(CLIENT_SOURCE)
  assert.ok(signature, "signatureOf не найдена")
  assert.doesNotMatch(signature[0], /config\.dim/)
})

test("повторные сбои загрузки ограничены потолком 30 с", () => {
  assert.match(CLIENT_SOURCE, /loadFailures/)
  assert.match(CLIENT_SOURCE, /30000/)
  const failed = /function failed\([\s\S]*?\n    \}/.exec(CLIENT_SOURCE)
  assert.ok(failed, "failed() не найдена")
  assert.match(failed[0], /loadFailures\+\+/)
  assert.match(failed[0], /nextDelay\(\)/)
})

test("затемнение лежит над обоями", () => {
  // Канва сцены приходит со своим z-index: holder — контекст наложения ниже dim.
  const holder = /holder\.style\.cssText = "([^"]*)"/.exec(CLIENT_SOURCE)
  const dim = /dim\.style\.cssText = "([^"]*)"/.exec(CLIENT_SOURCE)
  assert.ok(holder, "стиль holder не найден")
  assert.ok(dim, "стиль dim не найден")
  const zHolder = /z-index:(\d+)/.exec(holder[1])
  const zDim = /z-index:(\d+)/.exec(dim[1])
  assert.ok(zHolder && zDim, "у слоёв должен быть явный z-index")
  assert.ok(Number(zDim[1]) > Number(zHolder[1]), "dim обязан быть выше holder")
  // После успешного монтирования затемнение поднимают последним ребёнком.
  const loadOk = /function loadOk\([\s\S]*?\n    \}/.exec(CLIENT_SOURCE)
  assert.ok(loadOk, "loadOk() не найдена")
  assert.match(loadOk[0], /root\.appendChild\(dim\)/)
})

test("клиент возвращает слой фона, если окно перерисовало body", () => {
  assert.match(CLIENT_SOURCE, /new MutationObserver\(/)
  assert.match(CLIENT_SOURCE, /observe\(document\.body, \{ childList: true, subtree: false \}\)/)
  const restore = /new MutationObserver\(function \(\) \{[\s\S]*?\}\)\.observe/.exec(CLIENT_SOURCE)
  assert.ok(restore, "обсервер не найден")
  assert.match(restore[0], /insertBefore\(root, document\.body\.firstChild\)/)
  assert.match(restore[0], /apply\(lastState\)/)
})
test("������ ������ ��� ������ ���������� �������", () => {
  assert.match(CLIENT_SOURCE, /oc-wallpaper:refresh/)
  assert.match(CLIENT_SOURCE, /applyDim\(config\)/)
  assert.match(CLIENT_SOURCE, /oc-wallpaper:refresh/)
})
