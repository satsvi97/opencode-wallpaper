const fs = require("node:fs")
const path = require("node:path")

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png"])

function list(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

// Имена приходят из project.json: всё, что выходит за папку обоев, — не файл.
function inside(dir, name) {
  const base = path.resolve(dir)
  const file = path.resolve(base, name)
  return file.startsWith(base + path.sep) ? file : null
}

function isFile(dir, name) {
  if (!name) return false
  const file = inside(dir, name)
  if (!file) return false
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function previewOf(dir, files) {
  for (const name of ["preview.jpg", "preview.gif"]) {
    if (files.includes(name) && isFile(dir, name)) return name
  }
  return null
}

// Картинка обоев: файл из project.json, иначе первое изображение не-превью.
function pictureFile(dir, files, projectFile) {
  if (isFile(dir, projectFile)) return projectFile
  const candidates = files
    .filter((n) => IMAGE_EXT.has(path.extname(n).toLowerCase()) && !n.startsWith("preview."))
    .sort()
  return candidates[0] ?? null
}

function sizeMB(dir, file) {
  const full = inside(dir, file)
  if (!full) return 0
  try {
    return Math.round((fs.statSync(full).size / 1048576) * 10) / 10
  } catch {
    return 0
  }
}

function entryOf(id, dir) {
  const files = list(dir).filter((d) => d.isFile()).map((d) => d.name)
  const preview = previewOf(dir, files)
  const base = { id, dir, preview, sizeMB: 0 }

  let project
  try {
    project = JSON.parse(fs.readFileSync(path.join(dir, "project.json"), "utf8"))
  } catch {
    project = null
  }

  // Валидный JSON не гарантирует объект: null, [], "str", 123 — тоже «битый project.json».
  if (!project || typeof project !== "object" || Array.isArray(project)) {
    return { ...base, type: "image", title: id, file: pictureFile(dir, files), error: "project.json" }
  }

  const title = typeof project.title === "string" && project.title ? project.title : id
  const type = project.type

  if (type === "scene") {
    const ok = isFile(dir, "scene.pkg")
    return { ...base, type: "scene", title, file: ok ? "scene.pkg" : null, error: ok ? null : "scene.pkg", sizeMB: ok ? sizeMB(dir, "scene.pkg") : 0 }
  }

  if (type === "video") {
    const ok = isFile(dir, project.file)
    return { ...base, type: "video", title, file: ok ? project.file : null, error: ok ? null : "file", sizeMB: ok ? sizeMB(dir, project.file) : 0 }
  }

  if (type === "picture" || type === "preset") {
    const file = pictureFile(dir, files, project.file)
    return { ...base, type: "image", title, file, error: file ? null : "file" }
  }

  // web, application и незнакомые типы не показываем.
  return null
}

function scanWallpapers(dirs) {
  const out = []
  for (const root of dirs ?? []) {
    if (typeof root !== "string") continue
    for (const child of list(root)) {
      if (!child.isDirectory() || child.name.startsWith(".")) continue
      const entry = entryOf(child.name, path.join(root, child.name))
      if (entry) out.push(entry)
    }
  }
  return out
}

module.exports = { scanWallpapers }
