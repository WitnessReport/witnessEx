const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const context = vm.createContext({
  chrome: {
    runtime: { onInstalled: { addListener() {} }, onMessage: { addListener() {} } },
    contextMenus: { onClicked: { addListener() {} } },
  },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "background.js"), "utf8"), context);

test("photo matches show and escape available person details", () => {
  const html = context.buildPhotoSearchPopupHtml("", {
    items: [{ fullName: "Name", age: 42, city: "Tehran <test>", detentionStatus: "Arrested & detained" }],
  });
  assert.match(html, /Age: 42/);
  assert.match(html, /City: Tehran &lt;test&gt;/);
  assert.match(html, /Detention status: Arrested &amp; detained/);
});

test("photo matches omit unavailable details", () => {
  const html = context.buildPhotoSearchPopupHtml("", {
    items: [{ fullName: "Name", age: 0, city: "", detentionStatus: null }],
  });
  assert.doesNotMatch(html, /Age:|City:|Detention status:/);
});
