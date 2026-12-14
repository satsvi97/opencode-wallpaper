const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { scanWallpapers } = require("../lib/scan.cjs")

function makeWorkshop(projects) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ocw-shop-"))
  for (const [id, project, files] of projects) {
    const dir = path.join(root, id)
    fs.mkdirSync(dir, { recursive: true })
    if (project) fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify(project))
    for (const name of files) fs.writeFileSync(path.join(dir, name), "x")
  }
  return root
}

test("классифицирует сцену, видео и картинку, пропускает web", () => {
  const root = makeWorkshop([
    ["1", { type: "scene", file: "scene.pkg", title: "Сцена" }, ["scene.pkg", "preview.jpg"]],
    ["2", { type: "video", file: "a.mp4", title: "Видео" }, ["a.mp4"]],
    ["3", { type: "web", file: "index.html", title: "Веб" }, ["index.html"]],
    ["4", { type: "application", file: "x.exe", title: "Приложение" }, ["x.exe"]],
  ])
  const list = scanWallpapers([root])
  assert.deepEqual(list.map((e) => e.id).sort(), ["1", "2"])
  assert.equal(list.find((e) => e.id === "1").type, "scene")
  assert.equal(list.find((e) => e.id === "1").preview, "preview.jpg")
  assert.equal(list.find((e) => e.id === "1").error, null)
  assert.equal(list.find((e) => e.id === "2").preview, null)
})

test("сцена без scene.pkg попадает с ошибкой", () => {
  const root = makeWorkshop([["5", { type: "scene", title: "Пустая" }, []]])
  const [entry] = scanWallpapers([root])
  assert.equal(entry.type, "scene")
  assert.match(entry.error, /scene\.pkg/)
})

test("битый project.json и несуществующая папка не роняют скан", () => {
  const root = makeWorkshop([["6", null, ["scene.pkg"]]])
  fs.writeFileSync(path.join(root, "6", "project.json"), "{ битый")
  const list = scanWallpapers([root, "Z:\\нет-такой-папки"])
  assert.equal(list.length, 1)
  assert.equal(list[0].id, "6")
  assert.equal(list[0].error, "project.json")
})

test("project.json с не-объектом не роняет скан", () => {
  const root = makeWorkshop([])
  for (const [id, raw] of [
    ["10", "null"],
    ["11", "[]"],
    ['12', '"str"'],
    ["13", "123"],
  ]) {
    const dir = path.join(root, id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "project.json"), raw)
    fs.writeFileSync(path.join(dir, "scene.pkg"), "x")
  }
  const list = scanWallpapers([root])
  assert.deepEqual(list.map((e) => e.id).sort(), ["10", "11", "12", "13"])
  for (const entry of list) {
    assert.equal(entry.type, "image")
    assert.equal(entry.error, "project.json")
  }
})

test("видео с отсутствующим файлом попадает с ошибкой file", () => {
  const root = makeWorkshop([["14", { type: "video", file: "нет.mp4", title: "Пусто" }, []]])
  const [entry] = scanWallpapers([root])
  assert.equal(entry.type, "video")
  assert.equal(entry.error, "file")
  assert.equal(entry.file, null)
  assert.equal(entry.sizeMB, 0)
})

test("без аргумента и с мусором в списке папок не бросает", () => {
  assert.deepEqual(scanWallpapers(undefined), [])
  assert.deepEqual(scanWallpapers([null, 42]), [])
})

test("пропускает скрытые и служебные папки", () => {
  const root = makeWorkshop([
    ["7", { type: "video", file: "b.mp4", title: "Норм" }, ["b.mp4"]],
    [".tmp", { type: "video", file: "c.mp4" }, ["c.mp4"]],
  ])
  assert.deepEqual(scanWallpapers([root]).map((e) => e.id), ["7"])
})

test("file из project.json с ../ не считается файлом", () => {
  const root = makeWorkshop([
    ["8", { type: "video", file: "../../secret.mp4", title: "Дыра" }, []],
    ["9", { type: "picture", file: "../../secret.png", title: "Дыра" }, []],
  ])
  for (const entry of scanWallpapers([root])) {
    assert.equal(entry.file, null)
    assert.equal(entry.error, "file")
  }
})
