# ☾ Wallpaper Engine для OpenCode Desktop ✦

![License: MIT](https://img.shields.io/badge/license-MIT-e8c396?style=flat-square)
![OpenCode Desktop 2.5.1](https://img.shields.io/badge/OpenCode%20Desktop-2.5.1-8f88c8?style=flat-square)
![Platform: Windows](https://img.shields.io/badge/platform-Windows-5a4b8f?style=flat-square)

**Живые обои из твоего Steam Workshop прямо за интерфейсом OpenCode Desktop** —
видео, WebGL-сцены через WebWallGL и обычные картинки. Панели приложения
становятся матовым стеклом, сквозь которое видно фон, а читаемость текста
настраивается под любые обои.

> **English**: OpenCode Desktop plugin that plays Wallpaper Engine workshop wallpapers
> (video, WebGL scenes, images) behind the UI with frosted-glass panels, filters,
> presets and custom image upload. Tested with OpenCode Desktop 2.5.1 (Windows).
> Relies on the experimental `@opencode/plugin` GUI plugin API, so app updates may
> break it. MIT licensed.

---

## ✨ Что умеет

- 🖼 **Галерея обоев** — сетка с превью, поиск, фильтры *Все / Мои / Видео / Сцены / Картинки*, прокрутка, кнопка «Обновить».
- 📥 **Свои картинки** — кнопка «Загрузить свои» (PNG, JPG, WebP, GIF, BMP, AVIF) кладёт файл в `~/.config/opencode/wallpapers/` и показывает его во вкладке **«Мои»**; удаляется кнопкой «×».
- 🎛 **Вкладка «Вид»** — размытие, яркость, контраст, насыщенность; кадрирование *Заполнить / Вписать / Растянуть*, сдвиг X/Y, зум; прозрачность обоев и затемнение; FPS сцены 15/30/60; автосмена обоев по таймеру; пауза без фокуса; звук и громкость для видео.
- 🧊 **Вкладка «Стекло»** — пресеты (встроенные и свои), сила размытия под панелями 0–40 px, отдельная прозрачность левой панели, чата и правой панели, цвет вуали, тень текста для читаемости.
- 💾 **Пресеты и сброс** — «Сохранить текущие» запоминает вид и стекло как свой пресет; «Сброс» возвращает настройки к дефолтам, не трогая текущие обои, папку воркшопа и твои пресеты.
- ⚡ **Команды палитры** — «Wallpaper: открыть панель», «Wallpaper: следующая», «Wallpaper: выключить/включить».
- 🔒 **Без сети** — файлы читает локальный сервер плагина и отдаёт окну по `127.0.0.1`; наружу ничего не уходит.

---

## 🛠 Установка

**Требования**

- OpenCode Desktop с экспериментальными GUI-плагинами (проверено на **2.5.1**, Windows).
- Wallpaper Engine и подписанные обои в Steam Workshop (папка `431960`).
- Node.js не нужен для работы — только для запуска тестов (`npm test`).

**Шаги**

```powershell
.\install.ps1
```

1. Скрипт копирует `gui-experimental.cjs`, `index.js`, `package.json`, `lib/`, `vendor/`
   в `~/.config/opencode/plugins/wallpaper/` и заменяет старую копию.
2. Добавь `"./plugins/wallpaper"` в массив `"plugins"` файла `~/.config/opencode/opencode.jsonc`.
3. Перезапусти OpenCode Desktop.

Готово — панель **Wallpaper** появится в боковой области.

---

## 🖼 Откуда берутся обои

Из папки Steam Workshop для Wallpaper Engine. При первом запуске плагин сам ищет её
в типичных местах (`C:/Program Files (x86)/Steam/...`, `D:/SteamLibrary/...` и т.п.).
Если Steam стоит в другом месте — укажи путь в `~/.config/opencode/wallpaper.json`:

```json
{
  "workshop": "d:/steam/steamapps/workshop/content/431960",
  "extraDirs": ["e:/more-wallpapers"]
}
```

Файл создаётся сам при первом запуске. Остальные ключи (`fit`, `dim`, `blur`,
`brightness`, `contrast`, `saturation`, `opacity`, `posX`, `posY`, `zoom`,
`glass`, `veil`, `fps`, `renderDpr`, `audio`, `volume`, `pauseOnBlur`,
`rotateSec`, `textShadow`, `presets`, `current`, `enabled`, `allowScripts`)
можно править руками или через панель.

---

## ⚠️ Ограничения и совместимость

- Web-обои (type `web`) и `application` не поддерживаются — в список не попадают.
- Сцены больше 250 МБ пропускаются, чтобы окно не замирало на распаковке.
- Скрипты сцен выключены по умолчанию; включаются точечно в конфиге:
  `"allowScripts": { "<id обоев>": true }`.
- Свои видеофайлы не загружаются — только картинки.
- WebWallGL для сцен поддерживает только `cover`/`contain`; «Растянуть» у сцен работает как `cover`.
- Плагин опирается на экспериментальный GUI-API OpenCode Desktop — после обновления
  приложения может потребоваться правка.

---

## 📜 Лицензии и благодарности

- Код плагина — **MIT** (см. [`LICENSE`](LICENSE)).
- [`vendor/webwallgl.global.min.js`](vendor/webwallgl.global.min.js) —
  [webwallgl](https://github.com/oneincase/webwallgl) 3.2.0, MIT, автор **oneincase**
  (текст лицензии рядом — `vendor/webwallgl.LICENSE`).
- Идея и часть подхода — из
  [dsh-plugin-wallpaper-engine](https://github.com/elysia395/dsh-plugin-wallpaper-engine)
  (MIT, elysia395). Код не копировался, реализация своя.

☾ *Приятных обоев.* ✦
