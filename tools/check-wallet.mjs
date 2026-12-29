// Integration check for a disposable, configured HTTPS loopback deployment only.
// Use fresh keys on every run, never the operator key from a real deployment.
import assert from "node:assert/strict";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58, base64 } from "@scure/base";
const origin = process.argv[2] || "https://127.0.0.1:54543";
assert.match(origin, /^https:\/\/(?:127\.0\.0\.1|localhost):[0-9]{2,5}$/);
function wallet() {
  const key = ed25519.keygen();
  return {
    address: base58.encode(key.publicKey),
    sign: (message) =>
      base64.encode(ed25519.sign(new TextEncoder().encode(message), key.secretKey)),
  };
}
const owner = wallet(),
  contributor = wallet(),
  observer = wallet(),
  backup = wallet(),
  next = wallet();
async function call(action, body, cookie = "", expected = 200, more = {}) {
  const req = {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: { origin, cookie, "content-type": "application/json", ...more },
  };
  if (body !== undefined) req.body = JSON.stringify(body);
  const res = await fetch(origin + "/api/account/" + action, req);
  const data = await res.json();
  assert.equal(res.status, expected, action + " " + res.status + " " + (data.error || ""));
  const session = res.headers.get("set-cookie");
  if (session) {
    assert.match(session, /HttpOnly/i);
    assert.match(session, /; Secure/i);
    assert.match(session, /^__Host-/);
    assert.doesNotMatch(session, /; Domain=/i);
  }
  return { ...data, cookie: session?.split(";")[0] };
}
async function sign(key, intent = "sign-in", subject, cookie = "", signer = key) {
  const { nonce, message } = await call(
    "challenge",
    { intent, address: key.address, subject },
    cookie,
  );
  assert(
    message.includes(new URL(origin).host) &&
      message.includes(key.address) &&
      message.includes(nonce),
  );
  if (subject) assert(message.includes(subject));
  return { nonce, signature: signer.sign(message) };
}
async function login(key) {
  const u = await call("sign-in", await sign(key));
  assert.equal(u.user.address, key.address);
  assert(u.cookie);
  return u;
}
const challenge = { address: owner.address, intent: "sign-in" };
await call("challenge", challenge, "", 403, { origin: "https://outside.invalid" });
await call("sync-list", { table: "projects" }, "", 401);
const bad = await sign(owner, "sign-in", undefined, "", observer);
await call("sign-in", bad, "", 401);
const proof = await sign(owner);
const a = await call("sign-in", proof);
await call("sign-in", proof, "", 401);
const b = await login(contributor),
  c = await login(observer),
  same = await login(owner);
assert.equal(a.user.id, same.user.id);
assert.equal(a.user.operator, false);
assert.notEqual(a.user.id, b.user.id);
await call("sync-list", { table: "projects" }, a.cookie, 409, { "X-Lab-Account": b.user.id });
await call("sync-list", { table: "projects" }, b.cookie, 200, { "X-Lab-Account": b.user.id });
assert.equal((await call("session", undefined, a.cookie)).user.id, a.user.id);
console.log("OK  origin checks, signed sessions, wrong signer, single use, stable account");
const id = crypto.randomUUID(),
  now = new Date().toISOString(),
  agent = crypto.randomUUID();
const exp = {
  id,
  name: "Integration run " + id,
  process: "Check team access",
  baselineSteps: "",
  createdAt: now,
  updatedAt: now,
  states: {},
  trials: [],
  reviews: [],
  assumptions: { runsPerMonth: "", hourlyCost: "", currency: "" },
};
const put = { table: "experiments", item: exp };
await call("sync-put", put, a.cookie);
await call("sync-put", put, b.cookie, 403);
assert.equal((await call("experiment", { id }, b.cookie)).experiment, null);
await call(
  "sync-put",
  { table: "projects", item: { id: agent, name: "Private", updatedAt: now } },
  a.cookie,
);
assert.equal((await call("sync-list", { table: "projects" }, same.cookie)).rows[0].id, agent);
assert.equal((await call("sync-list", { table: "projects" }, b.cookie)).rows.length, 0);
console.log("OK  private sync, second device, ownership and isolation");
for (const [who, key, role] of [
  [b, contributor, "contributor"],
  [c, observer, "observer"],
]) {
  await call("invite-create", { id, address: key.address, role }, a.cookie);
  const pending = await call("invites-incoming", {}, who.cookie);
  assert.equal(pending.rows.length, 1);
  const invite = pending.rows[0].id;
  await call("invite-accept", { invite }, who === b ? c.cookie : b.cookie, 404);
  await call("invite-accept", { invite }, who.cookie);
  assert.equal((await call("experiment", { id }, who.cookie)).role, role);
  assert.equal((await call("invites-incoming", {}, who.cookie)).rows.length, 0);
}
const review = {
  id,
  kind: "review",
  payload: {
    id: crypto.randomUUID(),
    at: now,
    variant: "A",
    decision: "approved",
    reviewer: "Integration",
    note: "Verified",
  },
};
await call("entry-add", review, c.cookie, 403);
await call("entry-add", review, b.cookie);
assert.equal((await call("entries", { id }, a.cookie)).rows.length, 1);
const invite = (await call("invites", { id }, a.cookie)).rows.find(
  (v) => v.address === contributor.address,
).id;
await call("invite-revoke", { invite }, a.cookie);
assert.equal((await call("experiment", { id }, b.cookie)).experiment, null);
await call("leave", { id }, c.cookie);
assert.equal((await call("experiment", { id }, c.cookie)).experiment, null);
console.log("OK  addressed invitations, roles, shared reviews, removal and leaving");
const enroll = async (recovery = backup) =>
  call(
    "recovery-register",
    {
      primary: await sign(owner, "recovery-register", recovery.address, a.cookie),
      recovery: await sign(recovery, "recovery-accept", owner.address, a.cookie),
    },
    a.cookie,
  );
const rec = async () => ({
  recovery: await sign(backup, "recover", next.address),
  next: await sign(next, "recover-new-primary", backup.address),
});
assert.equal((await enroll()).user.recovery, backup.address);
await call("recovery-revoke", await sign(owner, "recovery-revoke", undefined, a.cookie), a.cookie);
await call("recover", await rec(), "", 403);
const rotated = wallet();
assert.equal((await enroll(rotated)).user.recovery, rotated.address);
assert.equal((await enroll()).user.recovery, backup.address);
const restored = await call("recover", await rec());
assert.equal(restored.user.id, a.user.id);
assert.equal(restored.user.address, next.address);
assert.equal((await call("session", undefined, same.cookie)).user, null);
await call("sync-list", { table: "projects" }, a.cookie, 401);
assert.equal((await call("sync-list", { table: "projects" }, restored.cookie)).rows[0].id, agent);
await call("sign-out", { everywhere: true }, restored.cookie);
assert.equal((await call("session", undefined, restored.cookie)).user, null);
console.log(
  "OK  recovery enrolment, revocation, primary rotation, retained work and session revocation",
);
