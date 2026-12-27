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

## Continue natively

Use the [pinned native workspace](https://github.com/Circular-fi/sol2lean/tree/a8edd3a64bc4b73963ef1c869d50863b67b4dc82) and its matching LeanSVM dependency for compilation and replay. Build the modules in that workspace after implementing the hand-written pieces. Check the Lean build log and the generated statements themselves. No browser action signs, deploys or replays transactions.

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
