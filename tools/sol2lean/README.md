# Solana ports for ???

This source fork pins [Circular-fi/sol2lean at a8edd3a](https://github.com/Circular-fi/sol2lean/tree/a8edd3a64bc4b73963ef1c869d50863b67b4dc82). The selected Rust and Python sources, upstream tests, Anchor IDL model and compatibility parser retain the original bytes. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for the upstream Apache-2.0 terms and attributions. The upstream notice describes the full distribution. This checkout contains no mainnet snapshots, deployed ELFs or third-party transaction histories.

## Choose an input

From the repository root, run `npm ci` with Node 24. Use a recent stable Rust toolchain for extraction. The parser reads your program source, Cargo manifest and build features. A standalone IDL lacks the original constraints.

```sh
npm run sol2lean:model -- tools/sol2lean/survey-desk -o model.json
npm run dev
```

Open **Solana** and import `model.json`. Alternatively, **Try Survey Desk** loads the checked-in extractor output without requiring a Rust install. The example is local and undeployed. Replace the crate path with your own and use matching feature flags if your program uses conditional compilation. Extract only code you are authorised to inspect.

For direct generation with Python, choose a fresh output folder. The native generator preserves existing handwritten handlers. Check the upstream command help for supported Anchor profiles and any extra flags needed when the model leaves a feature unresolved.

```sh
python3 -I tools/sol2lean/tools/s2l_gen.py model.json SurveyDesk --out exports/ports/Gen
```

## Understand the result

- **Checks** identify the guard, instruction, account and expected error. They have been emitted as source.
- **Handlers** contain failing placeholders for instruction logic. Implement them from your Rust specification.
- **Holes** identify constraints requiring manual translation. Zero holes can coexist with missing handler bodies.
- **Theorems** count generated statements for field functions. The count measures neither successful Lean compilation nor whole-program correctness.
- **ZIP** contains the generated modules under `ports/Gen/<Module>`, Report.json and provenance. It excludes the original JSON, the compiler and binary artifacts. Output can still encode source-specific information. Unpack into a clean location so local edits are preserved.

## Run native checks

Use trusted local inputs. The native process compiles generated Lean and runs binaries in a local SVM. It never requests wallet keys. Run it in an isolated environment if the sources or binaries are unfamiliar. The hosted page does not accept native source for execution.

On Linux x86-64, allow several GB of temporary disk. Use Python 3.11+, current stable Rust with Cargo, build-essential, pkg-config, OpenSSL development libraries, curl, patch, GNU tar and zstd. Setup downloads Lean 4.36.0 on Linux x86-64 if Lean is absent. On other systems install Lean 4.36.0 and Lake first. The Linux workflow is the tested target.

```sh
npm run sol2lean:native -- setup
npm run test:native
npm run sol2lean:native -- reference
```

The [installer](native/bootstrap.py) checks the downloaded archives against pinned SHA-256 digests, applies the upstream lean-svm patch, omits the optional Circular snapshot backend and builds the history runner. It checks generated validators against the pinned Serum sources and compiles the generated program with its completed upstream handlers. Dependencies live in `.native/`. Use a new empty directory for `S2L_HOME` to keep a separate install.

**Use the website**. The opening panel loads a dated receipt from [this build](../../public/sol2lean/native.json). To refresh both references, run the following command, expand **Run on this computer** and paste the local session key. Stop with Ctrl+C. Local network permissions may be required. The process listens on 127.0.0.1:8765, accepts only allowed origins and a fresh key, and runs the command configured at startup. It refuses files, URLs and arguments from HTTP. The browser sends the key only to that loopback address. Disconnecting the page leaves an active run on the computer.

```sh
npm run sol2lean:native -- serve
```

**Verify your own port**. Open the same model and module in the browser. Replace MyPort with the exact module name. Run one of the two commands.

```sh
npm run sol2lean:native -- verify --model model.json --module MyPort --out exports/proof.json
npm run sol2lean:native -- serve --model model.json --module MyPort
```

The runner generates fresh sources. Lean elaborates Types, Holes, Validate and Proofs in a clean directory. The inventory must agree with Report.json. For each theorem, the checker queries Lean for transitive axiom dependencies and permits only propext, Classical.choice and Quot.sound. A failed theorem or admitted proof stops the run. An empty inventory gives no_theorems and a nonzero exit. Lean checks the generated statements. This does not prove that the generator preserved the Rust semantics, that hand-written handlers are correct, or that compiled bytecode satisfies those statements.

In **D · Native**, import the JSON or use the session key. The browser checks the module, program, proof inventory and four source digests. A receipt is unsigned and can be forged. Regenerate locally or inspect the matching CI run before relying on it. Standard output is `.native/results/native.json` with raw reports under `.native/results/reports/`. Give each run its own `--out` directory to retain older evidence. A failed RPC call leaves any previous receipt unchanged.

**Replay a deployed program**. Use the Serum reference by default, or supply a deployed program and your own compiled candidate. The latter must have a single supported upgradeable-loader version and available history. Use the real port with completed handlers. A generated skeleton is unsuitable for testing full behaviour.

```sh
npm run sol2lean:native -- replay
npm run sol2lean:native -- replay --archive
npm run sol2lean:native -- replay --program "$PROGRAM_ID" --candidate ./port.so --out exports/run/native.json
npm run sol2lean:native -- serve --model model.json --module MyPort --candidate ./port.so
```

The runner reads finalized transactions using the public Solana mainnet-beta endpoint or an HTTPS endpoint supplied privately in the RPC_URL environment variable. The read allowlist is getGenesisHash, getAccountInfo, getSignaturesForAddress and getTransaction. It checks the cluster and executable, joins the newest records to the pinned Serum corpus and re-fetches the anchor transaction. An explicit `--archive` skips RPC and produces an offline label. Other programs use RPC history only. Pruned providers can omit old history. Use an archival RPC for those programs. The default limit is 10,000 additional signatures, configurable with `--maximum`. Missing transactions, ambiguous deployment versions and oversized histories stop the run. All re-execution is local. Nothing is signed or submitted to the network.

The original and candidate ELF digests use SHA-256 after trimming trailing zero padding. The history digest covers the exact ordered JSONL supplied to the runner. The baseline replays the original against itself. A missing or inconsistent baseline blocks comparison. The second pass uses the same records with a distinct candidate. **Limited** means the local binaries agreed but external calls or historical fidelity were incomplete. It never counts as a fully reproduced history. Inspect the stub list, token checks and historical outcome and lamport counters separately. An inconclusive result or a difference exits nonzero. The reference archive includes deployment records, stubbed external calls and historical balance differences, described in the [upstream report](https://github.com/Circular-fi/sol2lean/blob/a8edd3a64bc4b73963ef1c869d50863b67b4dc82/docs/phase1/REPORT.md). Only Serum Multisig has completed handlers and a replay in this reference pair. Survey Desk is an undeployed source example.

### Automated runs

[Lean proofs and Solana history](https://github.com/Velvet-Integers/--lamoo/actions/workflows/native.yml) runs on relevant pushes to main, daily at 05:17 UTC and by manual dispatch. Select archive explicitly for offline replay. If the default RPC is rate limited, repository owners can set the optional SOLANA_READONLY_RPC_URL Actions secret. This workflow has read-only repository permissions. Download the native artifact from a run, unzip it and import native.json on the Solana page. The two raw reports can also be opened individually in **C · Replay** for a matching port. Artifacts are retained for 14 days. Scheduled runs leave the published snapshot unchanged.

## Manual runner and source review

Use the [pinned native workspace](https://github.com/Circular-fi/sol2lean/tree/a8edd3a64bc4b73963ef1c869d50863b67b4dc82) and its matching LeanSVM dependency for compilation and replay. Build the modules in that workspace after implementing the hand-written pieces. Check the Lean build log and the generated statements themselves. The browser can request a local replay from your paired runner. It cannot sign or broadcast transactions.

With the original and candidate binaries, your own captured transactions and a prepared native runner, first replay the original on both sides to assess the baseline. Keep that report separate. Run a comparison with the same corpus and your candidate file. For example, with the native runner on PATH and the required local files available, use the following commands.

```sh
s2l-replay --program "$PROGRAM_ID" --corpus txs.jsonl --signatures sigs.json \
  --a original.so --b original.so --stub noop.so --json baseline.json
s2l-replay --program "$PROGRAM_ID" --corpus txs.jsonl --signatures sigs.json \
  --a original.so --b candidate.so --stub noop.so --json comparison.json
```

Import each report under **C · Replay**. A baseline that fails to reproduce chain outcomes weakens any conclusions from the comparison. Separate paths alone cannot establish which binaries ran. Skeleton runs omit handler behaviour. Account for skipped transactions, earlier deployments, stubbed programs, balance mismatches and known gaps before drawing conclusions. Matching tested inputs cannot establish equivalence on every possible input.

## Runtime and tests

The Vite config copies a fixed allowlist of files to the ignored `public/sol2lean/runtime/` directory. The worker downloads [Pyodide 0.29.3](https://github.com/pyodide/pyodide/tree/0.29.3) (MPL-2.0), the generator and the IDL model from the app origin on demand. The model enters an in-memory filesystem as data. A run terminates on completion, cancellation, failure or timeout. Model files are limited to 1.5 MB, generated output to 16 MB and imported replay reports to 25 MB. Review projects share the existing 500-row and 400-character cell limits. Oversized review transfers fail explicitly.

Run `npm run test:sol2lean` to test the Rust parser and Python generator, regenerate the example model and compare native CPython output byte for byte with the worker logic under Pyodide. The Node test supplies local assets and a worker adapter. Run `npm test` for the TypeScript boundaries and `npm run build && npm run test:preview` to probe the built app.
