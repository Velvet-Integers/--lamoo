/** ??? · ESM client for the lab's same-origin API. No dependencies and no automatic retries. */
export class Lab {
  #origin;
  #key;
  constructor({ baseUrl, apiKey } = {}) {
    const u = new URL(baseUrl ?? globalThis.location?.origin);
    if (
      (u.protocol !== "https:" &&
        !(u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))) ||
      u.username ||
      u.password
    )
      throw new Error("Use an HTTPS origin or loopback.");
    if (apiKey && typeof window !== "undefined") throw new Error("Keep LAB_API_KEY on the server.");
    this.#origin = u.origin;
    this.#key = apiKey;
  }
  async #call(action, body) {
    const r = await fetch(this.#origin + "/v1/" + action, {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(this.#key ? { Authorization: "Bearer " + this.#key } : {}),
      },
      body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d)
      throw Object.assign(new Error(d?.error || "Unexpected lab response"), { status: r.status });
    return d;
  }
  status() {
    return this.#call("status");
  }
  results() {
    return this.#call("results");
  }
  generate(body) {
    return this.#call("generate", body);
  }
  challenge(body) {
    return this.#call("challenge", body);
  }
  evolve(body) {
    return this.#call("evolve", body);
  }
  benchmark(body) {
    return this.#call("benchmark", body);
  }
  release(body) {
    return this.#call("release", body);
  }
  evidence(body) {
    return this.#call("evidence", body);
  }
  verify(body) {
    return this.#call("verify", body);
  }
  replay(body) {
    return this.#call("replay", body);
  }
  history(body) {
    return this.#call("history", body);
  }
  browser(body) {
    return this.#call("browser", body);
  }
  analytics(body) {
    return this.#call("analytics", body);
  }
  slack(body) {
    return this.#call("slack", body);
  }
  n8n(body) {
    return this.#call("n8n", body);
  }
  publicSheet(body) {
    return this.#call("public-sheet", body);
  }
  connect(body) {
    return this.#call("connect", body);
  }
  connections() {
    return this.#call("connections", {});
  }
  sheet(body) {
    return this.#call("sheet", body);
  }
  appendReview(body) {
    return this.#call("append-review", body);
  }
}
