const test = require("node:test");
const assert = require("node:assert/strict");
const { widgetContextMenu } = require("./widget-context-menu.cjs");
test("widget menu lists enabled modes and returns only supported commands", () => {
  const calls = [];
  const items = widgetContextMenu({ zh:true, top:true, modes:["stopwatch","unknown"], mode:"stopwatch" }, value => calls.push(value), () => calls.push("main"));
  assert.equal(items[0].checked,true);
  assert.equal(items[1].checked,true);
  for (const item of items) item.click?.();
  assert.deepEqual(calls,["pin","stopwatch","reset","main","hide"]);
});
