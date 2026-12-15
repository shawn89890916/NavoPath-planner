const assert = require("node:assert/strict");
const test = require("node:test");
const { readDesktopAuthLink, createDesktopAuthInbox } = require("./desktop-auth-link.cjs");
const code = "311a2467-0001-4217-9783-432640a37373";
const valid = "navopath://auth/confirm?code=" + code;

test("accepts only the exact native callback with one opaque code", () => {
  assert.equal(readDesktopAuthLink(valid), code);
  for (const invalid of [
    valid + "&code=" + code, valid + "#access_token=secret", valid + "&redirect_to=https://example.org",
    "navopath://evil/confirm?code=" + code, "navopath://auth@evil/confirm?code=" + code,
    "navopath://auth/confirm?access_token=" + code, "navopath://auth/confirm?code=%0A" + code,
    "https://auth/confirm?code=" + code, "navopath://auth:80/confirm?code=" + code,
  ]) assert.equal(readDesktopAuthLink(invalid), null, invalid);
});

test("keeps startup links until the primary renderer takes them once, then expires", () => {
  let at = 0;
  const inbox = createDesktopAuthInbox(300_000, () => at);
  assert.equal(inbox.receive(["NavoPath.exe", valid]), true);
  assert.equal(inbox.receive(["navopath://show"]), false);
  assert.equal(inbox.take(), code);
  assert.equal(inbox.take(), null);
  assert.equal(inbox.receive([valid]), true);
  at = 300_001;
  assert.equal(inbox.take(), null);
});
