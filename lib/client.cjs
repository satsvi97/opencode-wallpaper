// Чистые помощники: они же уходят внутрь CLIENT_SOURCE через toString(),
// чтобы окно и тесты считали одинаково.
function pickRenderer(type) {
  return type === "scene" || type === "video" || type === "image" ? type : null
}

function portRange(portStart, tries) {
  const count = Math.max(1, Math.floor(tries) || 1)
  const ports = []
  for (let i = 0; i < count; i++) ports.push(portStart + i)
  return ports
}

// Тело клиента. Никаких импортов и сборки: сервер отдаёт эту строку как /client.js.
// В окне приложения нет fs и process, поэтому всё тянется fetch-ем с 127.0.0.1.
const CLIENT_SOURCE = `(function () {
  "use strict";
  if (window.__ocWallpaperClient) return;

${pickRenderer.toString()}

${portRange.toString()}

  var POLL_MS = 3000;
  var BACKOFF = [3000, 3000, 6000, 12000, 30000];
  var GRADIENT = "linear-gradient(160deg, #150d22 0%, #06040a 55%, #0d0a1a 100%)";

  function warn(message, err) {
    console.warn("[wallpaper] " + message + (err && err.message ? ": " + err.message : ""));
  }

  function element(id) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      document.body.appendChild(el);
    }
    return el;
  }

  var started = false;

  function boot() {
    if (started) return;
    started = true;

    // Затемнение обязано быть НАД обоями: канва сцены ставит свои слои с z-index,
    // поэтому holder — отдельный контекст наложения (0), а dim выше него (1).
    var root = element("oc-wallpaper");
    var dim = element("oc-wallpaper-dim");
    root.style.cssText =
      "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;background:" + GRADIENT;
    dim.style.cssText = "position:absolute;inset:0;z-index:1;pointer-events:none;background:rgba(4, 2, 8, 0.25)";

    var holder = document.createElement("div");
    holder.style.cssText = "position:absolute;inset:0;z-index:0";
    root.appendChild(holder);
    root.appendChild(dim);

    var base = "";
    var applied = "";
    var currentId = null;
    var generation = 0;
    var instance = null;
    var video = null;
    var libPromise = null;
    var delay = POLL_MS;
    var failures = 0;
    var loadFailures = 0;
    var downWarned = false;
    var timer = 0;
    var lastState = null;
    var lastConfig = null;

    function numOr(value, fallback, min, max) {
      var n = typeof value === "number" && isFinite(value) ? value : fallback;
      return Math.min(max, Math.max(min, n));
    }

    // Тот же разбор вуали, что в style.cjs: только #rrggbb.
    function veilRgb(veil) {
      var m = /^#([0-9a-f]{6})$/i.exec(typeof veil === "string" ? veil : "");
      if (!m) return "4, 2, 8";
      var n = parseInt(m[1], 16);
      return ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255);
    }

    function mediaCss(fit) {
      var objectFit = fit === "contain" ? "contain" : fit === "fill" ? "fill" : "cover";
      return "position:absolute;inset:0;width:100%;height:100%;object-fit:" + objectFit;
    }

    function clearHolder() {
      while (holder.firstChild) holder.removeChild(holder.firstChild);
    }

    // Возврат на градиент: ошибка не должна давать белый или чёрный экран.
    function gradient() {
      clearHolder();
    }

    // Затемнение живёт только здесь: у style.cjs его нет, иначе два источника на одно число.
    function applyDim(config) {
      var value = typeof config.dim === "number" && isFinite(config.dim) ? Math.min(1, Math.max(0, config.dim)) : 0.25;
      var css = "rgba(" + veilRgb(config.veil) + ", " + value + ")";
      if (dim.style.background !== css) dim.style.background = css;
    }

    // Фильтры, зум, сдвиг и прозрачность обоев — CSS-ом на holder, без перемонтирования.
    function applyLook(config) {
      var blur = numOr(config.blur, 0, 0, 100);
      var brightness = numOr(config.brightness, 100, 0, 200);
      var contrast = numOr(config.contrast, 100, 0, 200);
      var saturation = numOr(config.saturation, 100, 0, 200);
      var opacity = numOr(config.opacity, 1, 0, 1);
      var zoom = numOr(config.zoom, 100, 100, 300);
      var posX = numOr(config.posX, 50, 0, 100);
      var posY = numOr(config.posY, 50, 0, 100);
      var parts = [];
      if (blur > 0) parts.push("blur(" + blur + "px)");
      if (brightness !== 100) parts.push("brightness(" + brightness / 100 + ")");
      if (contrast !== 100) parts.push("contrast(" + contrast / 100 + ")");
      if (saturation !== 100) parts.push("saturate(" + saturation / 100 + ")");
      var filter = parts.join(" ");
      if (holder.style.filter !== filter) holder.style.filter = filter;
      var opacityText = String(opacity);
      if (holder.style.opacity !== opacityText) holder.style.opacity = opacityText;
      var transform = zoom !== 100 ? "scale(" + zoom / 100 + ")" : "";
      if (holder.style.transform !== transform) holder.style.transform = transform;
      var origin = posX + "% " + posY + "%";
      if (holder.style.transformOrigin !== origin) holder.style.transformOrigin = origin;
      var media = video || holder.querySelector("img");
      if (media) {
        var position = posX + "% " + posY + "%";
        if (media.style.objectPosition !== position) media.style.objectPosition = position;
      }
      syncVideoAudio(config);
    }

    function syncVideoAudio(config) {
      if (!video) return;
      var audio = config.audio === true;
      var volume = numOr(config.volume, 50, 0, 100) / 100;
      if (video.muted !== !audio) video.muted = !audio;
      if (Math.abs(video.volume - volume) > 0.001) video.volume = volume;
    }

    // Стекло считает сервер: конфиг окну недоступен, а /style.css видит текущие значения.
    function styleTag() {
      var tag = document.getElementById("oc-wallpaper-glass");
      if (!tag) {
        tag = document.createElement("style");
        tag.id = "oc-wallpaper-glass";
        document.head.appendChild(tag);
      }
      return tag;
    }

    function refreshStyle() {
      return fetch(base + "/style.css", { cache: "no-store" })
        .then(function (res) {
          if (!res.ok) throw new Error("style " + res.status);
          return res.text();
        })
        .then(function (css) {
          var tag = styleTag();
          if (tag.textContent !== css) tag.textContent = css;
        })
        .catch(function (err) {
          warn("стекло", err);
        });
    }

    function clearStyle() {
      var tag = document.getElementById("oc-wallpaper-glass");
      if (tag) tag.textContent = "";
    }

    // Никаких двух инстансов одновременно: старый фон гасим до нового.
    function teardown() {
      var old = instance;
      instance = null;
      if (old) {
        try {
          if (typeof old.dispose === "function") old.dispose();
          else if (typeof old.release === "function") old.release();
        } catch (err) {
          warn("dispose", err);
        }
      }
      if (video) {
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch (err) {
          warn("video stop", err);
        }
        video = null;
      }
      clearHolder();
    }

    function assetUrl(id) {
      return base + "/asset/" + encodeURIComponent(id);
    }

    function loadLib() {
      if (window.WebWallGL) return Promise.resolve(window.WebWallGL);
      if (libPromise) return libPromise;
      libPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = base + "/webwallgl.js";
        script.onload = function () {
          if (window.WebWallGL) resolve(window.WebWallGL);
          else reject(new Error("webwallgl.js не дал window.WebWallGL"));
        };
        script.onerror = function () {
          reject(new Error("webwallgl.js не загрузился"));
        };
        document.head.appendChild(script);
      });
      libPromise.catch(function () {
        libPromise = null;
      });
      return libPromise;
    }

    function fetchBytes(url) {
      warn("диаг: запрос " + url)
      var timeout = new Promise(function (_, reject) {
        setTimeout(function () {
          reject(new Error("asset не ответил за 15 с"));
        }, 15000);
      });
      return Promise.race([timeout, fetch(url, { cache: "no-store" }).then(function (res) {
        warn("диаг: asset " + res.status + " type=" + (res.headers.get("content-type") || "нет"))
        if (res.status === 413) throw new Error("файл больше лимита");
        if (!res.ok) throw new Error("asset " + res.status);
        return res.arrayBuffer();
      }).then(function (buffer) {
        warn("диаг: прочитано " + buffer.byteLength)
        return new Uint8Array(buffer);
      })]);
    }

    // Загрузка или mount не удались: повтор по BACKOFF, потолок 30 с.
    // Битые File-ошибки (entry.error/tooBig) сюда не доходят.
    function failed(message, err) {
      loadFailures++;
      if (loadFailures === 1) warn(message, err);
      applied = "";
      delay = nextDelay();
      gradient();
    }

    // Потолок один на оба счётчика: и сервер, и сцена успокаиваются до 30 с.
    function nextDelay() {
      return BACKOFF[Math.min(Math.max(failures, loadFailures), BACKOFF.length - 1)];
    }

    // Успешный монтаж: warn о восстановлении один раз, счётчик и задержка назад.
    function loadOk() {
      // Библиотека сцены может ставить свои слои поверх: затемнение поднимаем последним.
      if (root.lastChild !== dim) root.appendChild(dim);
      if (loadFailures > 0) warn("фон снова на месте");
      loadFailures = 0;
      delay = nextDelay();
    }

    function showVideo(entry, config) {
      var el = document.createElement("video");
      el.loop = true;
      el.muted = true;
      el.defaultMuted = true;
      el.autoplay = true;
      el.setAttribute("muted", "");
      el.setAttribute("playsinline", "");
      el.webkitPlaysInline = true;
      el.style.cssText = mediaCss(config.fit);
      // Битый файл не перезапрашиваем каждые 3 с: один warn и градиент.
      el.addEventListener("error", function () {
        warn("видео " + entry.id + " не играет", null);
        if (video === el) {
          video = null;
          gradient();
        }
      });
      // Звук: по умолчанию выключен; громкость из конфига.
      var withAudio = config.audio === true;
      el.muted = !withAudio;
      el.volume = numOr(config.volume, 50, 0, 100) / 100;
      el.src = assetUrl(entry.id);
      holder.appendChild(el);
      video = el;
      loadOk();
      if (document.hidden) el.pause();
      else {
        var playing = el.play();
        if (playing && typeof playing.catch === "function") {
          playing.catch(function (err) {
            // Автозапуск со звуком может быть запрещён: повторяем без звука.
            if (withAudio) {
              el.muted = true;
              var retry = el.play();
              if (retry && typeof retry.catch === "function") retry.catch(function () {});
            } else {
              warn("автозапуск видео", err);
            }
          });
        }
      }
    }

    function showImage(entry, config) {
      var el = document.createElement("img");
      el.draggable = false;
      el.alt = "";
      el.style.cssText = mediaCss(config.fit);
      el.addEventListener("error", function () {
        warn("картинка " + entry.id + " не открылась", null);
        gradient();
      });
      el.src = assetUrl(entry.id);
      holder.appendChild(el);
      loadOk();
    }

    function showScene(gen, entry, config) {
      return loadLib().then(function (api) {
        warn("диаг: библиотека загружена")
        if (gen !== generation) return;
        return fetchBytes(assetUrl(entry.id)).then(function (bytes) {
          warn("диаг: байты " + bytes.length)
          if (gen !== generation) return;
          return api.mount(holder, {
            source: {
              scenePkg: function () {
                return Promise.resolve(bytes);
              },
            },
            fit: config.fit === "contain" ? "contain" : "cover",
            scripts: !!(config.allowScripts && config.allowScripts[entry.id] === true),
            renderDpr: typeof config.renderDpr === "number" ? config.renderDpr : 1,
            fps: typeof config.fps === "number" ? config.fps : 30,
          }).then(function (mounted) {
            warn("диаг: mount вернул " + (mounted ? typeof mounted : "undefined"))
            // Поздний ответ после смены обоев: инстанс не нужен, гасим сразу.
            if (gen !== generation) {
              try {
                if (mounted && typeof mounted.dispose === "function") mounted.dispose();
                else if (mounted && typeof mounted.release === "function") mounted.release();
              } catch (err) {
                warn("dispose late", err);
              }
              return;
            }
            instance = mounted;
            loadOk();
            if (document.hidden && instance && typeof instance.pause === "function") instance.pause();
          });
        });
      });
    }

    // Сюда не входит dim: ползунок затемнения не должен перемонтировать сцену.
    function signatureOf(entry, renderer, config) {
      return JSON.stringify([
        config.current,
        entry ? entry.type : null,
        renderer,
        config.enabled,
        config.fit,
        config.fps,
        config.renderDpr,
        config.allowScripts,
        entry ? entry.tooBig : null,
        entry ? entry.error : null,
      ]);
    }

    function apply(state) {
      var config = (state && state.config) || {};
      var list = state && Array.isArray(state.list) ? state.list : [];
      var entry = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === config.current) entry = list[i];
      }
      var renderer = entry ? pickRenderer(entry.type) : null;

      lastConfig = config;
      applyDim(config);
      applyLook(config);
      // Стекло (блюр, альфы зон и затемнение обоев) считает сервер: панель меняет
      // настройки через /settings, клиент перечитывает /style.css на каждом /state.
      if (config.enabled === false) clearStyle();
      else refreshStyle();

      // Смена обоев — новый файл, старые сбои к нему не относятся.
      if (config.current !== currentId) {
        currentId = config.current;
        loadFailures = 0;
      }

      var signature = signatureOf(entry, renderer, config);
      if (signature === applied) return Promise.resolve();
      applied = signature;

      generation++;
      var gen = generation;
      teardown();

      if (config.enabled === false) return Promise.resolve(gradient());
      if (!entry) return Promise.resolve(gradient());
      if (!renderer) return Promise.resolve(gradient());
      if (entry.error) {
        warn("обои " + entry.id + " не читаются");
        return Promise.resolve(gradient());
      }
      if (entry.tooBig) {
        warn("обои " + entry.id + " больше лимита, показываю градиент");
        return Promise.resolve(gradient());
      }

      if (renderer === "video" || renderer === "image") {
        try {
          if (renderer === "video") showVideo(entry, config);
          else showImage(entry, config);
        } catch (err) {
          failed("фон " + entry.id, err);
        }
        return Promise.resolve();
      }

      return showScene(gen, entry, config).catch(function (err) {
        if (gen !== generation) return;
        failed("сцена " + entry.id, err);
      });
    }

    function findBase() {
      var ports = Array.isArray(window.__ocWallpaperPorts) && window.__ocWallpaperPorts.length
        ? window.__ocWallpaperPorts
        : portRange(29777, 11);
      var index = 0;
      function next() {
        if (index >= ports.length) return Promise.resolve(null);
        var url = "http://127.0.0.1:" + ports[index++];
        return fetch(url + "/state", { cache: "no-store" }).then(function (res) {
          if (!res.ok) return next();
          return res.json().then(function (state) {
            // Маркер: чужой сервер на этом порту не наш.
            if (state && state.plugin === "oc-wallpaper") return { base: url, state: state };
            return next();
          });
        }).catch(function () {
          return next();
        });
      }
      return next();
    }

    // warn только на переходах: упавший сервер не должен печатать строку каждые 3 с.
    function up() {
      if (downWarned) warn("сервер плагина снова отвечает");
      downWarned = false;
      failures = 0;
      delay = nextDelay();
    }

    function down(err) {
      failures++;
      if (!downWarned) {
        warn("сервер плагина не отвечает", err);
        downWarned = true;
      }
      delay = nextDelay();
      if (failures >= 2) base = "";
    }

    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(poll, delay);
    }

    // Панель после сохранения настроек дёргает это событие: не ждём трёх секунд.
    window.addEventListener("oc-wallpaper:refresh", function () {
      if (timer) clearTimeout(timer);
      poll();
    });

    function fetchState() {
      return fetch(base + "/state", { cache: "no-store" })
        .then(function (res) {
          if (!res.ok) throw new Error("state " + res.status);
          return res.json();
        })
        .then(function (state) {
          // Маркер: чужой сервер на этом порту не наш.
          if (!state || state.plugin !== "oc-wallpaper") {
            base = "";
            throw new Error("на порту чужой сервер");
          }
          return state;
        });
    }

    // Одна попытка за тик: найденный /state сразу идёт в apply, второго запроса нет.
    function poll() {
      var statePromise = base
        ? fetchState()
        : findBase().then(function (found) {
            if (!found) return null;
            base = found.base;
            return found.state;
          });

      return statePromise
        .then(function (state) {
          if (!state) return down(null);
          up();
          lastState = state;
          return apply(state);
        })
        .catch(function (err) {
          down(err);
        })
        .then(function () {
          schedule();
        });
    }

    // Панель после своих /settings просит перечитать стекло, не дожидаясь опроса.
    window.addEventListener("oc-wallpaper:refresh", function () {
      if (base) refreshStyle();
    });

    function pauseMedia() {
      if (video) video.pause();
      if (instance) {
        try {
          if (typeof instance.pause === "function") instance.pause();
        } catch (err) {
          warn("пауза сцены", err);
        }
      }
    }

    function resumeMedia() {
      if (document.hidden) return;
      if (video) {
        var playing = video.play();
        if (playing && typeof playing.catch === "function") {
          playing.catch(function (err) {
            warn("видео после возврата", err);
          });
        }
      }
      if (instance) {
        try {
          if (typeof instance.play === "function") instance.play();
        } catch (err) {
          warn("пауза сцены", err);
        }
      }
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) pauseMedia();
      else resumeMedia();
    });

    // Пауза, когда окно приложения потеряло фокус (если включено в настройках).
    window.addEventListener("blur", function () {
      if (lastConfig && lastConfig.pauseOnBlur === true) pauseMedia();
    });
    window.addEventListener("focus", function () {
      if (lastConfig && lastConfig.pauseOnBlur === true) resumeMedia();
    });

    // Окно перерисовывает разметку и выбрасывает наш слой из body: возвращаем его
    // первым ребёнком и повторяем текущее состояние. Вставка идемпотентна (после неё
    // getElementById находит слой), поэтому цикла нет.
    new MutationObserver(function () {
      if (!document.body || document.getElementById("oc-wallpaper")) return;
      document.body.insertBefore(root, document.body.firstChild);
      // Сцена или видео могли умереть вместе с элементом: тогда монтируем заново.
      // Живой слой (instance/video/картинка в holder) не трогаем — он уже в дереве.
      if (!instance && !video && !holder.firstChild) applied = "";
      if (lastState) apply(lastState);
    }).observe(document.body, { childList: true, subtree: false });

    // Флаг после инициализации: сломанный старт не должен выглядеть как рабочий клиент.
    window.__ocWallpaperClient = true;
    poll();
  }

  if (document.body) boot();
  else document.addEventListener("DOMContentLoaded", boot);
})()`

module.exports = { pickRenderer, portRange, CLIENT_SOURCE }
