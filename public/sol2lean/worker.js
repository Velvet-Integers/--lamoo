// A fresh worker and an in-memory filesystem per run. Only local, version-locked
// engine files are fetched. Never insert input text into Python or a filename.
"use strict";
const runtime = new URL("./runtime/", self.location.href);
const namePattern = /^[A-Z][A-Za-z0-9]{0,47}$/;
const allowed =
  /^(Types|Validate|Program|Skeleton|Handlers|Holes|Proofs|Idl)\.lean$|^Report\.json$/;
async function asset(file) {
  const response = await fetch(new URL(file, runtime), { redirect: "error" });
  if (!response.ok) throw Error("Missing generator asset. Rebuild the application.");
  return response.text();
}
self.onmessage = async ({ data: { model, moduleName } }) => {
  try {
    if (!namePattern.test(moduleName) || typeof model !== "string" || model.length > 1500000)
      throw Error("Invalid module or oversized input.");
    importScripts(new URL("pyodide.js", runtime).href);
    const [py, generator, idl] = await Promise.all([
      self.loadPyodide({ indexURL: runtime.href, fullStdLib: false, stdout() {}, stderr() {} }),
      asset("s2l_gen.py"),
      asset("_anchor-idl-030.json"),
    ]);
    self.postMessage({ type: "running" });
    const fs = py.FS;
    fs.mkdirTree("/port/tools");
    fs.mkdirTree("/port/gen/models");
    fs.writeFile("/port/tools/s2l_gen.py", generator);
    fs.writeFile("/port/gen/models/_anchor-idl-030.json", idl);
    fs.writeFile("/port/model.json", model);
    py.globals.set("port_name", moduleName);
    const failure = py.runPython(`
import runpy, sys
sys.dont_write_bytecode = True
sys.argv = ["/port/tools/s2l_gen.py", "/port/model.json", port_name, "--out", "/port/Gen"]
failure = ""
try:
    runpy.run_path(sys.argv[0], run_name="__main__")
except (Exception, SystemExit) as problem:
    failure = type(problem).__name__ + ": " + str(problem)[:400]
failure
`);
    if (failure) throw Error(failure);
    const root = "/port/Gen/" + moduleName;
    const files = {};
    let bytes = 0;
    for (const name of fs.readdir(root).filter((name) => allowed.test(name))) {
      const path = root + "/" + name;
      bytes += fs.stat(path).size;
      if (bytes > 16000000) throw Error("Port exceeds 16 MB. Use the native generator.");
      files[name] = fs.readFile(path, { encoding: "utf8" });
    }
    self.postMessage({ type: "generated", files });
  } catch (error) {
    self.postMessage({ type: "error", message: String(error.message || error).slice(0, 480) });
  } finally {
    self.close();
  }
};
