// Один сервер на процесс. OpenCode грузит плагин отдельным модульным инстансом
// на каждое рабочее пространство, поэтому кэш инстанса и счётчик владельца живут
// в объекте процесса: иначе каждый workspace поднимает свой сервер и свой порт.

const KEY = "__ocWallpaper"

// Объект состояния общий на процесс; создаётся при первом обращении.
function stateOf(target = globalThis) {
  if (!target[KEY]) target[KEY] = { instance: null, starting: null, owner: 0 }
  return target[KEY]
}

// Один запуск на всех: параллельные вызовы ждут тот же промис.
async function serveOnce(state, start) {
  if (state.instance) return state.instance
  if (state.starting) return state.starting
  state.starting = (async () => {
    const server = await start()
    state.instance = server
    return server
  })()
  try {
    return await state.starting
  } finally {
    // Неудачный старт не должен запрещать следующую попытку.
    state.starting = null
  }
}

// Номер владельца выдаётся на каждый setup: поздний unload прошлого setup
// не должен гасить сервер, который новый setup уже переиспользовал.
function claim(state) {
  return ++state.owner
}

function release(state, server, mine) {
  if (mine !== state.owner || state.instance !== server) return null
  state.instance = null
  return server.close()
}

module.exports = { KEY, claim, release, serveOnce, stateOf }
