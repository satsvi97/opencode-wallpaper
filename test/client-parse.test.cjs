const test = require("node:test")
const assert = require("node:assert")
const { CLIENT_SOURCE } = require("../lib/client.cjs")

test("исходник клиента разбирается как скрипт браузера", () => {
  assert.doesNotThrow(() => new Function(CLIENT_SOURCE))
})
