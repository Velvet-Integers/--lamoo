import { describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import {
  LIMIT,
  SESSION_MS,
  hashToken,
  isOperator,
  issueChallenge,
  migrate,
  recover,
  registerRecovery,
  revokeRecovery,
  sessionUser,
  signIn,
  type Challenge,
  type Ctx,
  type Link,
  type Session,
  type Store,
} from "@/lib/lab/account/auth.server";
import {
  pageOrigin,
  requireOrigin,
  sessionCookie,
  trustedOrigins,
} from "@/lib/lab/account/http.server";
import { buildReport, reportMessage, sealReport, verifyReport } from "@/lib/lab/account/report";
import {
  buildMessage,
  encodeSignature,
  isAddress,
  parseMessage,
  verifySignature,
  type Intent,
} from "@/lib/lab/account/siws";

/** A throwaway keypair made for one test. Never a real person's wallet. */
function wallet() {
  const k = ed25519.keygen();
  const address = base58.encode(k.publicKey);
  return {
    address,
    sign: (message: string) => ed25519.sign(new TextEncoder().encode(message), k.secretKey),
  };
}
type W = ReturnType<typeof wallet>;

/** In-memory copy of the private wallet tables with the same uniqueness and single-use rules. */
function memory() {
  const challenges = new Map<
    string,
    Challenge & { ipHash: string; created: string; used: boolean }
  >();
  const links: (Link & { revoked: boolean })[] = [];
  const sessions: (Session & { tokenHash: string })[] = [];
  const store: Store = {
    async recentChallenges(address, ipHash, since) {
      const all = [...challenges.values()].filter((c) => c.created >= since);
      return {
        address: all.filter((c) => c.address === address).length,
        ip: ipHash ? all.filter((c) => c.ipHash === ipHash).length : 0,
      };
    },
    async addChallenge(c) {
      challenges.set(c.nonce, {
        ...c,
        created: new Date(new Date(c.expiresAt).getTime() - 5 * 60_000).toISOString(),
        used: false,
      });
    },
    async takeChallenge(nonce, now) {
      const c = challenges.get(nonce);
      if (!c || c.used || c.expiresAt <= now) return null;
      c.used = true;
      return c;
    },
    async linkByAddress(address) {
      return links.find((l) => !l.revoked && l.address === address) ?? null;
    },
    async linksOf(userId) {
      return links.filter((l) => !l.revoked && l.userId === userId);
    },
    async addLink(l) {
      if (
        links.some(
          (x) =>
            !x.revoked && (x.address === l.address || (x.userId === l.userId && x.kind === l.kind)),
        )
      )
        return false;
      links.push({ ...l, id: crypto.randomUUID(), revoked: false });
      return true;
    },
    async revokeLink(id) {
      const l = links.find((x) => x.id === id);
      if (l) l.revoked = true;
    },
    async replaceRecovery(previous, address) {
      const found = links.find((l) => !l.revoked && l.kind === "recovery" && l.id === previous.id);
      if (!found || links.some((l) => !l.revoked && l.address === address)) return false;
      found.address = address;
      found.id = crypto.randomUUID();
      return true;
    },
    async replacePrimary(userId, address) {
      if (links.some((x) => !x.revoked && x.address === address)) return false;
      links
        .filter((x) => x.userId === userId && x.kind === "primary")
        .forEach((x) => (x.revoked = true));
      links.push({ id: crypto.randomUUID(), userId, address, kind: "primary", revoked: false });
      sessions.filter((s) => s.userId === userId).forEach((s) => (s.revoked = true));
      return true;
    },
    async addSession(s) {
      sessions.push({ ...s, id: crypto.randomUUID(), revoked: false });
    },
    async sessionByHash(tokenHash) {
      return sessions.find((s) => s.tokenHash === tokenHash) ?? null;
    },
    async revokeSession(id) {
      const s = sessions.find((x) => x.id === id);
      if (s) s.revoked = true;
    },
    async revokeSessions(userId) {
      sessions.filter((s) => s.userId === userId).forEach((s) => (s.revoked = true));
    },
    async sweep() {},
  };
  return { store, sessions, links };
}

const ORIGIN = "https://lamoo.app";
function setup(operatorWallet = "") {
  const m = memory();
  const ctx: Ctx = {
    store: m.store,
    origin: ORIGIN,
    operatorWallet,
    now: Date.parse("2026-12-29T10:00:00Z"),
  };
  const proof = async (
    w: W,
    intent: Intent,
    subject?: string,
    user: Awaited<ReturnType<typeof sessionUser>> = null,
    signer: W = w,
  ) => {
    const c = await issueChallenge(ctx, { address: w.address, intent, subject, ip: "" }, user);
    return {
      nonce: c.nonce,
      signature: encodeSignature(signer.sign(c.message)),
      message: c.message,
    };
  };
  const login = async (w: W) => {
    const s = await signIn(ctx, await proof(w, "sign-in"));
    return { ...s, user: (await sessionUser(ctx, s.token))! };
  };
  return { ...m, ctx, proof, login };
}

describe("wallet sign-in messages", () => {
  it("builds a Sign-In with Solana message that names domain, address, network, nonce and expiry", async () => {
    const { ctx } = setup();
    const w = wallet();
    const c = await issueChallenge(ctx, { address: w.address, intent: "sign-in", ip: "" }, null);
    const f = parseMessage(c.message)!;
    expect(
      c.message.startsWith(
        `lamoo.app wants you to sign in with your Solana account:\n${w.address}\n`,
      ),
    ).toBe(true);
    expect(f).toMatchObject({
      domain: "lamoo.app",
      uri: ORIGIN,
      address: w.address,
      chain: "mainnet",
      nonce: c.nonce,
      requestId: "sign-in",
      issuedAt: "2026-12-29T10:00:00.000Z",
      expiresAt: "2026-12-29T10:05:00.000Z",
    });
    expect(f.statement).toContain("not a transaction");
    expect(c.nonce.length).toBeGreaterThanOrEqual(32);
  });
  it("rejects a message with one changed byte, and text that is not the exact format", () => {
    const w = wallet();
    const text = buildMessage({
      domain: "lamoo.app",
      address: w.address,
      statement: "s",
      uri: ORIGIN,
      chain: "mainnet",
      nonce: "n".repeat(32),
      issuedAt: "a",
      expiresAt: "b",
      requestId: "sign-in",
    });
    const sig = w.sign(text);
    expect(verifySignature(text, sig, w.address)).toBe(true);
    expect(verifySignature(text + " ", sig, w.address)).toBe(false);
    expect(verifySignature(text, sig, wallet().address)).toBe(false);
    expect(parseMessage(text + "\nextra")).toBeNull();
    expect(isAddress("not-an-address")).toBe(false);
    expect(isAddress(w.address)).toBe(true);
  });
});

describe("wallet sign-in", () => {
  it("signs in only after a valid signature and keeps one stable private id per wallet", async () => {
    const t = setup();
    const w = wallet();
    const a = await t.login(w);
    const b = await t.login(w);
    expect(a.account.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(b.account.id).toBe(a.account.id);
    expect(a.account.address).toBe(w.address);
    expect(a.token).not.toBe(b.token);
    // Only a hash of the token is stored.
    expect(t.sessions.some((s) => s.tokenHash === a.token)).toBe(false);
    expect(t.sessions.some((s) => s.tokenHash === hashToken(a.token))).toBe(true);
    expect((await t.login(wallet())).account.id).not.toBe(a.account.id);
  });
  it("a challenge alone signs nobody in", async () => {
    const t = setup();
    await issueChallenge(t.ctx, { address: wallet().address, intent: "sign-in", ip: "" }, null);
    expect(t.sessions).toHaveLength(0);
    expect(t.links).toHaveLength(0);
  });
  it("refuses a replayed challenge", async () => {
    const t = setup();
    const p = await t.proof(wallet(), "sign-in");
    await signIn(t.ctx, p);
    await expect(signIn(t.ctx, p)).rejects.toMatchObject({ status: 401 });
  });
  it("refuses a signature from another wallet, and the challenge cannot be retried", async () => {
    const t = setup();
    const w = wallet();
    const p = await t.proof(w, "sign-in", undefined, null, wallet());
    await expect(signIn(t.ctx, p)).rejects.toMatchObject({ status: 401 });
    expect(t.sessions).toHaveLength(0);
    const c = parseMessage(p.message)!;
    await expect(
      signIn(t.ctx, { nonce: c.nonce, signature: encodeSignature(w.sign(p.message)) }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("refuses an expired challenge, another site's origin and a wrong intent", async () => {
    const t = setup();
    const w = wallet();
    const late = await t.proof(w, "sign-in");
    await expect(
      signIn({ ...t.ctx, now: t.ctx.now! + 5 * 60_000 + 1 }, late),
    ).rejects.toMatchObject({ status: 401 });
    const elsewhere = await t.proof(w, "sign-in");
    await expect(
      signIn({ ...t.ctx, origin: "https://evil.example" }, elsewhere),
    ).rejects.toMatchObject({ status: 401 });
    const other = await t.proof(w, "migrate");
    await expect(signIn(t.ctx, other)).rejects.toMatchObject({ status: 401 });
    expect(t.sessions).toHaveLength(0);
  });
  it("refuses unknown intents, bad addresses, malformed proofs and too many requests", async () => {
    const t = setup();
    const w = wallet();
    await expect(
      issueChallenge(t.ctx, { address: "abc", intent: "sign-in", ip: "" }, null),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      issueChallenge(t.ctx, { address: w.address, intent: "admin", ip: "" }, null),
    ).rejects.toMatchObject({ status: 400 });
    await expect(signIn(t.ctx, { nonce: "x", signature: "y" })).rejects.toMatchObject({
      status: 401,
    });
    for (let i = 0; i < LIMIT.perAddress; i++)
      await issueChallenge(t.ctx, { address: w.address, intent: "sign-in", ip: "" }, null);
    await expect(
      issueChallenge(t.ctx, { address: w.address, intent: "sign-in", ip: "" }, null),
    ).rejects.toMatchObject({ status: 429 });
  });
  it("ends sessions on expiry and on revoke, and rejects unknown tokens", async () => {
    const t = setup();
    const s = await t.login(wallet());
    expect(await sessionUser(t.ctx, "A".repeat(43))).toBeNull();
    expect(await sessionUser({ ...t.ctx, now: t.ctx.now! + SESSION_MS + 1 }, s.token)).toBeNull();
    await t.store.revokeSession(s.user.sessionId);
    expect(await sessionUser(t.ctx, s.token)).toBeNull();
  });
  it("gives operator access only to the exact configured primary wallet", async () => {
    const op = wallet();
    const t = setup(op.address);
    expect((await t.login(op)).account.operator).toBe(true);
    expect((await t.login(wallet())).account.operator).toBe(false);
    expect(isOperator(op.address, "")).toBe(false);
    expect(isOperator(op.address, op.address.toLowerCase())).toBe(false);
    expect((await setup().login(op)).account.operator).toBe(false);
  });
});

describe("moving an earlier account to a wallet", () => {
  it("keeps the earlier account id and refuses wallets or accounts that are already linked", async () => {
    const t = setup();
    const old = "3f0e7a52-9d2a-4c56-8a6e-0b1c2d3e4f50";
    const w = wallet();
    const s = await migrate(t.ctx, await t.proof(w, "migrate"), old);
    expect(s.account.id).toBe(old);
    expect((await t.login(w)).account.id).toBe(old);
    await expect(migrate(t.ctx, await t.proof(wallet(), "migrate"), old)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      migrate(t.ctx, await t.proof(w, "migrate"), crypto.randomUUID()),
    ).rejects.toMatchObject({ status: 409 });
    // A sign-in signature cannot be used to migrate.
    await expect(
      migrate(t.ctx, await t.proof(wallet(), "sign-in"), crypto.randomUUID()),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe("recovery wallet", () => {
  async function withRecovery(operatorWallet = "") {
    const t = setup(operatorWallet);
    const primary = wallet(),
      rec = wallet();
    const s = await t.login(primary);
    const account = await registerRecovery(t.ctx, s.user, {
      primary: await t.proof(primary, "recovery-register", rec.address, s.user),
      recovery: await t.proof(rec, "recovery-accept", primary.address, s.user),
    });
    return { t, primary, rec, s, account };
  }
  it("preserves the current recovery wallet if another account takes the replacement", async () => {
    const { t, primary, rec, s } = await withRecovery();
    const replacement = wallet();
    const proofs = {
      primary: await t.proof(primary, "recovery-register", replacement.address, s.user),
      recovery: await t.proof(replacement, "recovery-accept", primary.address, s.user),
    };
    t.ctx.store.replaceRecovery = async () => false;
    await expect(registerRecovery(t.ctx, s.user, proofs)).rejects.toMatchObject({ status: 409 });
    expect((await sessionUser(t.ctx, s.token))?.recovery).toBe(rec.address);
  });
  it("needs a fresh primary signature and a signature from a different recovery wallet", async () => {
    const { t, primary, rec, s, account } = await withRecovery();
    expect(account.recovery).toBe(rec.address);
    const other = wallet();
    // Recovery proof signed by the wrong key.
    await expect(
      registerRecovery(t.ctx, s.user, {
        primary: await t.proof(primary, "recovery-register", other.address, s.user),
        recovery: await t.proof(other, "recovery-accept", primary.address, s.user, wallet()),
      }),
    ).rejects.toMatchObject({ status: 401 });
    // Primary names one wallet, a different one accepted.
    await expect(
      registerRecovery(t.ctx, s.user, {
        primary: await t.proof(primary, "recovery-register", wallet().address, s.user),
        recovery: await t.proof(other, "recovery-accept", primary.address, s.user),
      }),
    ).rejects.toMatchObject({ status: 401 });
    // Same wallet twice, and signed-out requests.
    await expect(
      issueChallenge(
        t.ctx,
        { address: primary.address, intent: "recovery-register", subject: primary.address, ip: "" },
        s.user,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      issueChallenge(
        t.ctx,
        { address: primary.address, intent: "recovery-register", subject: other.address, ip: "" },
        null,
      ),
    ).rejects.toMatchObject({ status: 401 });
    // Someone else cannot ask for a challenge in the name of this account's primary wallet.
    const stranger = await t.login(wallet());
    await expect(
      issueChallenge(
        t.ctx,
        { address: primary.address, intent: "recovery-register", subject: other.address, ip: "" },
        stranger.user,
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("is unique across accounts and cannot sign in directly", async () => {
    const { t, rec } = await withRecovery();
    const b = await t.login(wallet());
    const bw = t.links.find((l) => l.userId === b.account.id)!;
    await expect(
      registerRecovery(t.ctx, b.user, {
        primary: { nonce: "n".repeat(40), signature: encodeSignature(new Uint8Array(64)) },
        recovery: await t.proof(rec, "recovery-accept", bw.address, b.user),
      }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(signIn(t.ctx, await t.proof(rec, "sign-in"))).rejects.toMatchObject({
      status: 403,
    });
    // A wallet that already has an account cannot become someone's recovery wallet.
    const taken = wallet(),
      owner = wallet();
    await t.login(taken);
    const o = await t.login(owner);
    await expect(
      registerRecovery(t.ctx, o.user, {
        primary: await t.proof(owner, "recovery-register", taken.address, o.user),
        recovery: await t.proof(taken, "recovery-accept", owner.address, o.user),
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("replaces a lost primary wallet only with both signatures, ends old sessions and keeps the account id", async () => {
    const { t, primary, rec, s } = await withRecovery();
    const next = wallet();
    // One signature is not enough.
    await expect(
      recover(t.ctx, {
        recovery: await t.proof(rec, "recover", next.address),
        next: { nonce: "n".repeat(40), signature: encodeSignature(new Uint8Array(64)) },
      }),
    ).rejects.toMatchObject({ status: 401 });
    // A wallet that is not a recovery wallet cannot take over.
    const thief = wallet();
    await expect(
      recover(t.ctx, {
        recovery: await t.proof(thief, "recover", next.address),
        next: await t.proof(next, "recover-new-primary", thief.address),
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect((await sessionUser(t.ctx, s.token))?.address).toBe(primary.address);

    const r = await recover(t.ctx, {
      recovery: await t.proof(rec, "recover", next.address),
      next: await t.proof(next, "recover-new-primary", rec.address),
    });
    expect(r.account.id).toBe(s.account.id);
    expect(r.account.address).toBe(next.address);
    expect(r.account.recovery).toBe(rec.address);
    expect(await sessionUser(t.ctx, s.token)).toBeNull();
    expect((await sessionUser(t.ctx, r.token))?.id).toBe(s.account.id);
    // The lost wallet no longer reaches the account: it would start a new, empty one.
    expect((await t.login(primary)).account.id).not.toBe(s.account.id);
  });
  it("does not carry operator access over to the replacement wallet", async () => {
    const op = wallet();
    const t = setup(op.address);
    const rec = wallet(),
      next = wallet();
    const s = await t.login(op);
    expect(s.account.operator).toBe(true);
    await registerRecovery(t.ctx, s.user, {
      primary: await t.proof(op, "recovery-register", rec.address, s.user),
      recovery: await t.proof(rec, "recovery-accept", op.address, s.user),
    });
    const r = await recover(t.ctx, {
      recovery: await t.proof(rec, "recover", next.address),
      next: await t.proof(next, "recover-new-primary", rec.address),
    });
    expect(r.account.operator).toBe(false);
  });
  it("can be removed with a primary signature, after which recovery is refused", async () => {
    const { t, primary, rec, s } = await withRecovery();
    await expect(
      revokeRecovery(t.ctx, s.user, await t.proof(primary, "sign-in")),
    ).rejects.toMatchObject({ status: 401 });
    expect(
      (
        await revokeRecovery(
          t.ctx,
          s.user,
          await t.proof(primary, "recovery-revoke", undefined, s.user),
        )
      ).recovery,
    ).toBeNull();
    const next = wallet();
    await expect(
      recover(t.ctx, {
        recovery: await t.proof(rec, "recover", next.address),
        next: await t.proof(next, "recover-new-primary", rec.address),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("trusted origins and the session cookie", () => {
  const post = (headers: Record<string, string>) =>
    new Request("https://lamoo.app/api/account/sign-in", { method: "POST", headers });
  it("accepts production, named test origins and local dev only, exactly", () => {
    const prod = trustedOrigins(
      "https://preview.example.dev, http://insecure.example, https://x.example/path",
      false,
    );
    expect([...prod].sort()).toEqual(["https://lamoo.app", "https://preview.example.dev"]);
    expect(trustedOrigins("", true).has("http://localhost:8080")).toBe(true);
    expect(
      requireOrigin(post({ origin: "https://lamoo.app", "sec-fetch-site": "same-origin" }), prod),
    ).toBe("https://lamoo.app");
    for (const h of [
      {},
      { origin: "https://evil.example" },
      { origin: "https://lamoo.app.evil.example" },
      { origin: "http://localhost:8080" },
      { origin: "null" },
      { origin: "https://lamoo.app", "sec-fetch-site": "cross-site" },
    ])
      expect(() => requireOrigin(post(h), prod)).toThrow();
    expect(
      pageOrigin(
        new Request("https://lamoo.app/api/account/session", { headers: { host: "lamoo.app" } }),
        prod,
      ),
    ).toBe("https://lamoo.app");
    expect(
      pageOrigin(
        new Request("https://x/api/account/session", { headers: { host: "evil.example" } }),
        prod,
      ),
    ).toBeNull();
  });
  it("is HttpOnly, Secure and host-only, Lax in production and partitioned only inside the hosted preview frame", () => {
    const c = sessionCookie("https://lamoo.app", "tok", 60);
    expect(c).toBe("__Host-qqq_sid=tok; Path=/; HttpOnly; Secure; Max-Age=60; SameSite=Lax");
    expect(sessionCookie("https://preview.example.dev", "tok", 60)).toContain(
      "SameSite=None; Partitioned",
    );
    expect(c).not.toMatch(/Domain=/i);
  });
});

describe("signed experiment reports", () => {
  const stats = [
    {
      variant: "Baseline",
      trials: 2,
      completed: 2,
      completionRate: 1,
      accuracy: 0.5,
      medianSeconds: 41.5,
    },
    {
      variant: "A",
      trials: 1,
      completed: 0,
      completionRate: 0,
      accuracy: undefined,
      medianSeconds: undefined,
    },
  ];
  function signed() {
    const w = wallet();
    const report = buildReport({
      domain: "lamoo.app",
      signer: w.address,
      experiment: { id: "e-1", name: "Intake", updatedAt: "2026-12-29T09:00:00.000Z" },
      stats,
      reviews: [{ variant: "A", decision: "approved", at: "2026-12-29T09:30:00.000Z" }],
      counts: { trials: 3, reviews: 1 },
      issuedAt: "2026-12-29T10:00:00.000Z",
    });
    return { w, file: sealReport(report, w.sign(reportMessage(report))) };
  }
  it("verifies an untouched report and is the same for the same content", () => {
    const { w, file } = signed();
    const v = verifyReport(JSON.parse(JSON.stringify(file)));
    expect(v.ok).toBe(true);
    expect(v.ok && v.report.signer).toBe(w.address);
    expect(file.message).toContain("does not prove the results are correct");
    expect(file.message).toContain(`Experiment: e-1`);
    const reordered = {
      ...file,
      report: Object.fromEntries(Object.entries(file.report).reverse()),
    };
    expect(verifyReport(reordered).ok).toBe(true);
  });
  it("rejects unsigned extra fields both inside the report and around it", () => {
    const { file } = signed();
    expect(verifyReport({ ...file, notes: "additional text" }).ok).toBe(false);
    expect(
      verifyReport({
        ...file,
        report: { ...file.report, counts: { ...file.report.counts, extra: 1 } },
      }).ok,
    ).toBe(false);
  });
  it("detects changed metrics, a changed signature, a swapped signer and a foreign file", () => {
    const { file } = signed();
    const metrics = structuredClone(file);
    metrics.report.metrics[1]!.completionRate = 1;
    expect(verifyReport(metrics)).toMatchObject({ ok: false, reason: "content" });
    const forged = structuredClone(file);
    forged.report.metrics[1]!.completionRate = 1;
    forged.message = reportMessage(forged.report);
    expect(verifyReport(forged)).toMatchObject({ ok: false, reason: "signature" });
    const other = signed();
    expect(verifyReport({ ...file, signature: other.file.signature })).toMatchObject({
      ok: false,
      reason: "signature",
    });
    const signer = structuredClone(file);
    signer.report.signer = other.w.address;
    expect(verifyReport(signer).ok).toBe(false);
    expect(verifyReport({ hello: 1 })).toMatchObject({ ok: false, reason: "format" });
  });
});
