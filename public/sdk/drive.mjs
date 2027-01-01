/** Question Mark Lab · version 1. Send only sandbox rules and action keys. */
export function drivingTest(base = "https://lamoo.app") {
  const url = new URL("/api/drive", base);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    throw Error("Use HTTPS or loopback.");
  if (url.username || url.password) throw Error("No credentials required.");
  async function request(input) {
    const res = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      ...(input
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          }
        : {}),
    });
    if (!res.ok) throw Error("Drive API returned HTTP " + res.status);
    const result = await res.json();
    if (result.version !== "drive/1") throw Error("Unknown rules version.");
    return result;
  }
  async function startRun(rules, agent) {
    if (
      typeof agent !== "string" ||
      !agent.trim() ||
      agent.trim().length > 64 ||
      /\p{C}/u.test(agent)
    )
      throw Error("Supply a short agent label.");
    const fixed = structuredClone(rules),
      actions = [];
    let state = await request({ rules: fixed, actions }),
      busy = false,
      ticket = null;
    function read() {
      return structuredClone({ ...state, ticket });
    }
    async function step(action) {
      if (
        busy ||
        state.ended ||
        !Object.hasOwn(state.view.options, action) ||
        typeof action !== "string"
      )
        throw Error("Unavailable action.");
      busy = true;
      try {
        const next = await request({ rules: fixed, actions: [...actions, action] });
        actions.push(action);
        state = next;
        if (state.ended)
          ticket = {
            version: "drive/1",
            rules: fixed,
            agent: agent.trim(),
            actions,
            id: crypto.randomUUID(),
            time: new Date().toISOString(),
          };
        return read();
      } finally {
        busy = false;
      }
    }
    return { step, read };
  }
  async function run(rules, agent, decide) {
    const session = await startRun(rules, agent);
    let state = session.read();
    for (let i = 0; i < 6 && !state.ended; i++)
      state = await session.step(await decide(state.view));
    if (!state.ended) throw Error("No final verdict within the action limit.");
    return state;
  }
  return Object.freeze({ catalogue: () => request(), startRun, run });
}
