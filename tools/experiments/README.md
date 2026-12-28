# Reproducing an experiment in ???

The [execution lab](https://lamoo.app/sol2lean#execution-lab) reads the last reviewed run. A new run replaces the display only after structural validation and local Paperproof verification. Loading a file never runs its programs. Results imported from other people are unsigned. A matching digest can establish file consistency, but it cannot tell you who ran an experiment.

## Run in GitHub Actions

Open [Runtime comparisons and historical transactions](https://github.com/Velvet-Integers/--lamoo/actions/workflows/experiments.yml) and select **Run workflow** on main. Optionally enter a public mainnet signature. Unzip the artifact. In **Execution lab → Import run** choose either `recorded/experiments.json` or `historical/experiments.json`.

Each run also verifies the reviewed baseline against new executions. The scheduled run requests a public archive replay of the captured transaction. When the provider is unavailable the scheduled probe emits a warning and a provider log. A requested signature must succeed or the job fails. No current-state substitution, wallet, signing or transaction submission is involved. The public signature appears in logs and is sent to the archive provider. Artifacts do not overwrite the website's reviewed run.

## Run locally

Use Linux x86-64, Python 3.11 or newer, curl, tar, a C build toolchain, rustup with stable Rust, and Node.js 24 for the npm commands. Commands below run at repository root. Allow space for two Rust build trees. The initial setup checks archive digests and installs executables in `.native/experiments`. Use an empty directory in `LAB_TOOLS` to isolate a different set of pins.

```sh
npm run experiments -- setup
npm run experiments -- run
python3 tools/experiments/check.py .native/results/experiments.json
npm run experiments -- serve
```

Paste the temporary key into **Pair an execution runner**. The runner listens on 127.0.0.1:8765 and takes the scenario and transaction from the command line. Stop it with Ctrl+C before switching to the separate native Sol2Lean service. Alternatively import `.native/results/experiments.json` without starting a server.

- Pass `--signature "$SIGNATURE"` to **run** or **serve** for an online archive replay instead of the recorded state. The provider must cover that slot, program and account history.
- Pass `--case /absolute/path/to/trusted.toml` for a local Solean program case. Use a case you control, including its compiled program, and zero CU tolerance. The case must be supported by both engines.
- Pass `--out PATH` to write elsewhere. `--strict` exits nonzero on any measured difference after writing evidence. The reviewed five-case run intentionally triggers that exit. `check.py` compares against the reviewed baseline, including existing differences.

## Reading results

| Component | What ran | Scope |
| --- | --- | --- |
| [AkashJana18/solean](https://github.com/AkashJana18/solean/tree/2a3f56aff35c7c7c042bff91d5c78a991a33a005) | LiteSVM and Lean Client 0.19.0 over the same compiled programs | Counter, vault and noop agreed. AMM and lending recorded four and six unexpected account observations. Inspect each step before attributing a cause. |
| [xternet/svm-replay](https://github.com/xternet/svm-replay/tree/fad3916ff7b6dd795c4a7743a4b5984a7c2d01d0) | svm-replay 0.3.1 and Agave on saved historical state or TxLab | The reviewed transaction is at slot 370652318. Its recorded input digest must match and the baseline execution must agree with historical evidence. |
| [david-engelmann/paperproof](https://github.com/david-engelmann/paperproof/tree/431154eed394185640b707244e603cfbf8845f12) | Native CLI on every run and browser WASM on import | Seven SHA-256 claims cover the five comparison files, transaction evidence and run metadata. A custom case has three claims. |
| [cauli/lean4-wasm-in-browser](https://github.com/cauli/lean4-wasm-in-browser/tree/931ef48162ffb5fdacedda5f027c71d3e9adf8fc) | Lean 4 worker with the Init snapshot | The separate [browser desk](https://lamoo.app/lean-check/index.html) checks one named theorem. Its opening arithmetic comes from the native Serum receipt. This does not prove program equivalence. |
| [deepshal99/variantkit](https://github.com/deepshal99/variantkit/tree/abe014eb5df197443999aaaaaf5d825a0b13c37d) | Adapted decision schema and control diff | Compare editable previews on the same source data. A decision records the intended winner and the other variant IDs. The studio keeps prior revisions within the normal retention limit. |
| [chandanritvik/cue](https://github.com/chandanritvik/cue/tree/2107e7510c50a64661317204bab497c1584fbbed) | External study API and aggregate report import | Self-hosted, optional. The in-app observer runs locally and independently of the Cue service. |

**Evidence tools.** Open **Paperproof** to edit a Markdown report and replace the text files. Use unique filenames under 2 MB total. Verified means the explicit evidence predicates passed. Untagged prose receives no such guarantee. Try changing one hash character and verifying again.

**Browser assets.** Vite invokes `prepare.mjs` to fetch pinned runtime bytes from the official browser Lean release on GitHub and the Paperproof playground, validate SHA-256 and produce compressed slices under `public/proof-assets`. A fresh build requires network access and tar. For offline builds preseed `PROOF_ASSET_DIR` with `lean-runtime-fixture.tar.gz`, `paperproof_playground.js` and `paperproof_playground_bg.wasm` from the sources listed in the script. The desk rechecks each reconstructed binary. Open the checker in a top-level HTTPS or localhost tab with service workers and cross-origin isolation enabled. The first check transfers roughly 47 MB and needs considerable memory. Use the [native toolchain](../sol2lean/README.md) for generated modules. The web adaptations carry their notices in [public/licences](../../public/licences).

## Cue

1. Open a multi-variant project and select **Tune & test side by side**. The three previews use fresh state. Editing controls can reset a preview. Changing revisions or leaving the page discards unsaved observations.
2. Enter a task. A participant can opt in to one local observation. Start a version, perform the task and mark the outcome or discard the observation. A dead click is a click outside common controls. A burst means three clicks within 35 CSS pixels and 750 ms. Hiding the tab increments the tab-change count. The observer keeps counts and elapsed time, with no raw pointer coordinates, screenshots, microphone or typed answers in the export. Completion is self-reported.
3. **Export observations** includes task text and control labels. **Decision JSON** includes the proposed design changes. Review exports for sensitive content. **Choose & save** creates a new revision, then **Release winner** produces one standalone tool. Preview telemetry is absent from release HTML.
4. For a separate study choose **Cue → Export study**. This saves the task and titles. Start your own Cue instance and set the following environment variables. The command asks for the password privately unless `CUE_PASSWORD` is supplied. Only HTTPS or loopback HTTP origins are accepted.

```sh
export CUE_URL=http://127.0.0.1:8080
export CUE_EMAIL='your-account@example.org'
python3 tools/experiments/cue.py create study.json
```

The command creates a **draft** with three tasks for a three-way study. It disables screen, microphone, required recording and device collection. Optionally pass one `--url` per variant in order, pointing to the actual hosted interfaces. Otherwise add destinations manually in Cue. Review the consent wording, targets and access controls before you distribute anything. Cue records events on its own study page. It cannot observe arbitrary cross-origin content. An interrupted request can leave a partial draft. Check Cue before retrying.

After participants finish, use the test ID printed by the command and import the resulting file with **Import Cue report**. A fresh output filename is required. The export strips individual answers, recordings and session details.

```sh
python3 tools/experiments/cue.py export "$TEST_ID" --out cue-report.json
```

Cue runs separately under its own licence. No Cue server code, logins or participant data are bundled with this project.
