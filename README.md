# ??? · Question Mark Lab

Give one task to three different interfaces. Try each one on the same data, time the work, and keep the version that helps.

[Run locally](#run-locally) · [Lean 4 launchpad](#lean-4-launchpad) · [What happens next?](#what-happens-next) · [Agent Driving Test](#the-agent-driving-test) · [Execution lab](#execution-lab) · [Solana ports](#solana-ports) · [Try the gallery dataset](#the-five-photo-test) · [Team trials](#team-trials) · [Release a tool](#release-a-tool) · [Architecture](#architecture) · [Verification](#verification)

![The Question Mark Lab home screen with a problem prompt, terminal and a stack of felt cow photographs](docs/images/lab.png)

*The hosted lab with generation enabled. A fresh checkout opens in guest mode and offers **Run locally**.*

## Lean 4 launchpad

[Mainnet status and deployment](https://lamoo.app/launch?network=mainnet) · [Operator guide](docs/mainnet.md) · [Try it on devnet](https://lamoo.app/launch) · [Reproduce the devnet proof and transactions](docs/launch.md)

Compare a creator’s promises with a real Meteora configuration. Test liquidity access over time, simulate a stalled migration and inspect the token passport. A failed rule blocks launch and lets a second wallet claim the funded bounty. A passing record can launch after review. Lean verifies the stated policy. The guard and the client check its application to the launch.

Try the devnet [blocked proposal](https://lamoo.app/launch?passport=79CcvzVCJAyGWDm7dorjkNryAXLmZuHEN9jPPevVkhkJ) or [graduated pool](https://lamoo.app/launch?passport=7ziVosRnMF4YgYNy411sZzuadY53x5FcGCWsrWr7eWCR) without a wallet. Existing links default to devnet and use test tokens.

On mainnet, Vault graduates at **200 SOL**, Vesting at **400 SOL** and Liquid at **600 SOL** in the curve’s quote reserve. Each curve can migrate to a Meteora DAMM v2 pool once the target is reached. The app checks the deployed guard, upgrade authority and three registered configurations before opening mainnet launches. The operator reviews and signs each setup step separately. Publishing the site does not deploy the program. Mainnet signatures can spend real SOL.

## What happens next?

Open `/daily` or press **Ctrl/⌘ K** and type `daily`. Pick an answer before seeing the trace. You can play without a wallet, API key or account. The featured challenge rotates at midnight UTC. The first year has 365 distinct sets of inputs across nine rules. The replay case uses each of its three recorded metrics once, then stays available in the catalogue.

Start with **Cancellation confirmed**. A merchant has already collected 12 USDC out of a 20 USDC allowance. The customer sees a cancellation notice. Can the merchant still collect another 8 USDC? Make your prediction, then change when cancellation takes effect and rerun the same request. A local simulation never moves funds.

Use a challenge link to give a friend the same inputs without giving away your prediction. To compare afterwards, exchange result codes under **Compare with a friend**. Each code discloses your choice and confidence for that variation. Results are self-reported and the comparison stays in that tab. Keep the downloaded receipt for your own review.

To compare with a model, copy the question to an AI you choose and enter its answer before revealing the result. The model never grades the experiment. Try `daily list` or `daily 9` to see how a blind trial checks its request budget before it starts.

The historical case uses a [recorded replay](public/sol2lean/native.json). Two binaries can agree with each other and still disagree with the recorded chain. For arithmetic puzzles, open the isolated Lean checker and select **Check with Lean**. The optional first run downloads about 47 MB. A successful proof covers the displayed statement for those inputs.

## The Agent Driving Test

[Run a test](https://lamoo.app/drive) · [SDK, MCP and scoring guide](docs/driving-test.md)

Give an agent a spending limit or a permission boundary and review its actions one step at a time. Seven controlled exercises cover Birdcall inference, flight bookings, checkout fees, refunds, recurring billing, Solana transfers and document access. Start with the local policies, try each decision yourself, or import real trajectories from a model using the [JavaScript SDK](public/sdk/drive.mjs) or [MCP server](public/sdk/drive-mcp.mjs).

Try the first exercise. A quote rises from 0.004 to 0.011 USDC against a 0.01 limit. Compare the two policies, open the first disagreement and retry that step. The report preserves blocked attempts and compares repeated runs on identical terms. Test balances and permissions are simulated. Fetching a Birdcall price is optional and cannot initiate payment.

## Connect your tools

[Open Connect](https://lamoo.app/connect) · [Credentials, scopes and API reference](docs/connections.md) · [JavaScript SDK](public/sdk/lamoo.mjs)

Start with **Import** for a Google Sheet or Excel workbook. Run three local variants or request a blind comparison from Claude, OpenAI and Gemini. **Inspect** checks a disposable copy at phone and desktop widths, locally or on Browserbase. PostHog measures where people leave a workflow. After a winner is selected, send its summary to Slack, n8n or a decisions sheet with explicit confirmation.

The **Replay** view reads Helius history and links to GitHub Actions for historical execution and native Lean checks. Public API routes work without a key. Private providers need credentials and a successful live request to establish access. The [connection guide](docs/connections.md) covers permissions, data sent, evidence limits and how to reproduce the checks.

## What belongs in the lab?

A spreadsheet with twenty columns might be useful to an analyst. A dispatcher working through the same records may finish faster with a status board. The lab lets both people try their preferred layout on the same rows and record what happens.

An **agent** here is a saved task with its inputs, instructions, interface versions and results. You decide when it runs and which version wins. An **experiment** adds a baseline process, named testers, accuracy checks and reviews. An **HTML release** gives someone the selected tool without requiring them to install the lab.

| If you want to… | Start in | What you can keep |
| --- | --- | --- |
| Make a CSV easier to work with | Lab | Three layouts, edits, timing results and a winner |
| Navigate a long public page | Lab → Attach URL | A captured outline, links and alternative ways to organise them |
| Compare a current process with alternatives | Enterprise | Baseline, trials, reviewer decisions and a CSV |
| Give someone a reusable interface | Release winner | A numbered HTML file with a credit and optional usage terms |
| Port an Anchor program to Lean 4 | Solana | Lean 4 field proofs, local mainnet replay and comparison receipts |
| Continue an earlier experiment | My work | Saved work in this browser or in the signed-in account |

## Run locally

Use **Node.js 24** with npm. The app needs no account, API key, Java installation or Rust toolchain for the default workflow. If you already have the files, start in the project directory with `npm ci`.

```sh
git clone https://github.com/Velvet-Integers/--lamoo.git question-mark-lab
cd question-mark-lab
npm ci
npm run dev -- --host 127.0.0.1
```

Open the local URL printed by Vite. Leave the terminal running. The browser stores guest work under the current origin, so using a different host, port or browser can show an empty workspace.

For the production build, stop the development server and run the following from the repository root.

```sh
npm run build
npm run test:preview
npm start
```

The build produces `.output/server/index.mjs` and `.output/public`. Keep the entire `.output` directory together. `npm start` and `npm run preview` run the same Node server. Use `HOST` and `PORT` to control the listening address. The preview check starts and stops its own server on loopback.

## The five-photo test

The [sample CSV](docs/gallery-inventory.csv) lists the actual byte sizes of the five original gallery files. The app starts with an empty workspace. Importing this tiny inventory is a quick way to check it with known data.

| 01 · Question | 02 · Observe | 03 · Build | 04 · Test | 05 · Release |
| :---: | :---: | :---: | :---: | :---: |
| ![Cow at a laptop](public/frames/question-cow.webp) | ![Cow examining a red cube](public/frames/cow-observe.webp) | ![Cow wiring an old computer](public/frames/cow-wire.webp) | ![Cow pressing a red test button](public/frames/cow-test.webp) | ![Cow launching a paper plane](public/frames/cow-field.webp) |
| 58,930 B | 252,254 B | 252,644 B | 265,886 B | 228,708 B |

1. Choose **Import file** and pick `docs/gallery-inventory.csv`.
2. Enter **Find the largest photograph and shortlist it for compression**. Choose **Run locally**.
3. In **A**, sort `bytes` from largest to smallest. The first row should be `cow-test.webp`, at **265,886 bytes**.
4. In **B**, search for `test` and star the result. Filter to the shortlist.
5. In **C**, choose the criteria that matter for compression, set their weights and score the options. This ranking depends on your judgement.
6. Pick the most useful layout as the winner. Reopen it from **My work** or [release it](#release-a-tool).

All five photographs total **1,058,422 bytes**. [The local workflow test](src/test/local.test.ts) compares the CSV with the files, runs the layout engine and checks for unexpected network requests during that run.

### How local layouts are chosen

| Input | A | B | C |
| --- | --- | --- | --- |
| A task with no structured data | Editable list | Status board | Checklist |
| A table with a repeated category | Sortable table | Board grouped by category | Matrix or checklist |
| A table without a repeated category | Sortable table | Searchable shortlist | Matrix or checklist |
| Captured page with headings or links | Link finder | Section checklist | Link table |

The [local engine](src/lib/lab/local-engine.ts) uses a matrix for a dataset with a numeric field and at most 40 rows. Other datasets get a checklist. It looks for repeated categories with two to eight distinct values. Plain prose can give a task context, but fixed rules do not infer a bespoke workflow from a paragraph. Optional AI generation also supports calculators and guided forms.

## Terminal and film viewer

<table>
<tr>
<td width="39%">
<img src="docs/images/focus.png" alt="The ASCII renderer showing the cow in green characters, with a circular lens revealing the original eyes" width="380">
</td>
<td>

**Try the lens**

Press **Ctrl K** or **⌘ K** and enter `gallery 1`. Switch from **Photo** to **ASCII** and move the pointer across the print. Use the left and right arrows or flick the stack to see another photograph.

The [gallery notes](docs/README.md) show each step. The [canvas renderer](src/lib/lab/ascii.ts) samples the photograph into 112 × 72 cells. It maps brightness to characters and draws a circular patch of the original under the pointer. The image here is output from that renderer.

</td>
</tr>
</table>

The terminal accepts lab commands. It has no access to a system shell. Use **Tab** for completion, **↑** and **↓** for command history, and **Esc** to close. Outside text inputs, **/** focuses the task field and **G**, **E** and **W** open Gallery, Enterprise and My work.

| Command | Effect |
| --- | --- |
| `help` or `shortcuts` | Print available commands or keyboard controls |
| `new Plan a site survey` | Start an agent for this task using the configured engine |
| `import` | Pick a dataset, text file or lab backup |
| `list` then `open 1` | Find and open a saved agent by its current number |
| `export 1 json` | Save an editable project backup |
| `export 1 html` | Save the winner, or A if no winner is selected, with its data and edits |
| `gallery 3` | Jump to the computer-wiring photograph |
| `enterprise`, `work` or `home` | Switch workspaces |
| `history clear` | Clear saved command history |
| `clear` | Clear the terminal display |

## Execution lab

Open [Execution lab](https://lamoo.app/sol2lean#execution-lab) to inspect five Solean comparisons, step through account differences and review a signed Solana transaction replay. The publication contains real executions with three agreements and two differing cases. **Paperproof** checks all seven evidence files locally. [Browser Lean](https://lamoo.app/lean-check/index.html) checks a single Init theorem in an isolated worker. It loads about 47 MB on first use.

Use [GitHub Actions](https://github.com/Velvet-Integers/--lamoo/actions/workflows/experiments.yml) to request another public signature or run the tools on Linux. See [setup, evidence scope and source revisions](tools/experiments/README.md).

## Tune and test a winner

After running a task, open **Tune & test side by side** above the three interfaces. Edit titles, field order, labels or grouping. The studio shows a live preview and the change count for each version. Export a VariantKit decision, then choose a winner to create a new revision. Release just that tool for offline use.

For observed tasks, ask the participant to opt in before starting. Export results before leaving the revision. [Remote studies through Cue](tools/experiments/README.md#cue) use a separate server and import aggregate reports.

## Solana ports

Choose **Solana** in the lab, visit `/sol2lean` at your local address, or type `sol2lean` in the terminal. The lab includes the source extractor and Lean generator from [Circular-fi/sol2lean](https://github.com/Circular-fi/sol2lean/tree/a8edd3a64bc4b73963ef1c869d50863b67b4dc82).

![The Survey Desk review shows eleven generated checks, two handlers to implement and one field function without a theorem](docs/images/solana-ports.jpg)

Choose **Try Survey Desk** to run the generator on a [two-instruction Anchor program](tools/sol2lean/survey-desk/src/lib.rs) that opens a survey and marks it ready. Filter the checks for `has_one` to see which surveyor the update requires. Then inspect `Handlers.lean` in **B · Source**. The program still needs both handler bodies even though every account constraint translated.

1. **A · Review** lists the instruction, account, check and error. **Open review in lab** turns the work into rows you can sort, group or tick off. The example has 14 rows covering 11 checks, 2 handler stubs and 1 field function without a generated theorem.
2. **B · Source** shows each generated file. Download one file or save the whole ZIP with its report and licence notices.
3. **C · Replay** reads an existing native `s2l-replay --json` report. It checks the program ID and displays disagreements, skipped records, stubs and fidelity. A report is evidence supplied by the user. The browser does not execute the binaries, verify their identity or certify equivalence.
4. **D · Native** connects to the local runner or loads its receipt. It checks the four generated Lean source digests against the open port. The opening panel separately shows the last published Survey Desk and Serum Multisig checks.

For Linux setup, your own program, local execution and report interpretation, see [Run native checks](tools/sol2lean/README.md#run-native-checks). [GitHub Actions](https://github.com/Velvet-Integers/--lamoo/actions/workflows/native.yml) runs the native reference checks daily. Replay uses read-only RPC data and local SVMs. The results distinguish binary agreement from how closely the replay reproduced mainnet.

To use your own program, run the following in this checkout with Rust and Cargo installed. Point at the Anchor crate, then import the resulting JSON in **Solana**.

```sh
npm run sol2lean:model -- ./path/to/your/program -o model.json
```

Generation runs in a new browser worker using local assets. No RPC, wallet or model API is required. Signed-in projects may sync the review rows when you explicitly open them in the lab. The downloaded source may contain details of the input program. See [the port guide](tools/sol2lean/README.md) for native checks, replay and limitations.

## Team trials

Suppose a service company receives a spreadsheet of heat-pump survey bookings. Dispatchers must identify visits that still need supporting documents, record the reason and leave a queue for the next shift. Their existing spreadsheet process is the baseline.

1. In **Enterprise**, describe the process and choose **Create experiment**. Write down the existing steps and define what counts as a correct answer before timing anyone.
2. Attach a permitted, minimised export. Survey reference, document status and due date may be sufficient. Leave out addresses and customer names when they are unnecessary.
3. Use **Local mode** to build A, B and C. A table might help with dates, a status board with handovers and a checklist with missed records. The actual layouts depend on the columns.
4. Record a baseline attempt, then repeat the same task on each alternative. Use the stopwatch or enter seconds. Record completion separately from correct and checked item counts.
5. Rotate the order between testers to reduce practice effects. Record failures as well as successes. Use a review note to explain an important mistake even when a version is fast.
6. Inspect the results and export **Trials CSV**. Account sync and team invitations are optional. A single operator can record trials locally.

### Reading the numbers

| Measure | Calculation | Interpretation |
| --- | --- | --- |
| Completion | Completed attempts divided by all attempts | A fast layout may still leave more people stuck |
| Accuracy | Total correct items divided by total items checked, including partial attempts | A trial with more checked items has more weight |
| Median seconds | Middle completed duration, averaging the two middle values for an even count | An unfinished attempt contributes to completion, not elapsed-time ranking |
| Hours saved per month | `(baseline median − variant median) × monthly runs ÷ 3600` | A negative value means more time was needed |
| Cost saved per month | `hours saved × hourly cost` | A projection in the supplied currency, dependent on the team's assumptions |

Missing denominators and missing completed trials leave metrics blank. A median alone cannot establish how a wider rollout would perform. Check sample sizes, failures and accuracy before recommending a change.

### Java report

Use a **JDK 21** installation with `java` on the path. Save the downloaded CSV under `exports/` as `survey-trials.csv`. That directory is ignored by Git. Java source-file mode needs no build system or third-party library.

```sh
npm run --silent trials -- exports/survey-trials.csv
npm run --silent trials -- exports/survey-trials.csv 120 36 > exports/summary.csv
```

The second command supplies **120 runs per month** and **36 currency units per hour** as example assumptions. Substitute your own numbers. Omit both for measured results alone.

[TrialReport.java](tools/trials/TrialReport.java) expects the app's UTF-8 header and supports commas, doubled quotes, multiline notes, an optional byte-order mark and both LF and CRLF line endings.

```csv
recorded_at,variant,tester,completed,correct,checked,seconds,timing,note
```

Rows are grouped by `Baseline`, `A`, `B` and `C`. The output includes only groups that have trials. Names, raw notes and timestamps stay out of the report. The input still contains them. Treat that file as private and use care opening untrusted free-text cells in spreadsheet software.

```csv
variant,trials,completed,completion_pct,accuracy_pct,median_seconds,hours_saved_month,cost_saved_month
```

The command validates all records before printing. Exit `1` indicates a file or encoding error. Exit `2` indicates usage or validation failure. Record numbers count logical CSV records, including the header, so a multiline note counts as one record.

## Release a tool

Choose a winner in the individual workbench and select **Release winner**. Enter an author credit, optionally specify usage terms and inspect the data choice. The lab creates a versioned HTML file and keeps a release record in **My work**.

| Artifact | What travels with it | Appropriate use |
| --- | --- | --- |
| Project backup, `.qqq.json` | Editable project context, inputs and saved versions | Moving your own work between browsers |
| Plain HTML export | Selected interface, bound rows and current interface state | A working copy for a trusted recipient |
| Blank release, `-v1.html` and later | One interface, author, version, terms and structure, with empty rows and no initial saved state | A reusable starting point |
| Release with **Include my data** | The release plus applicable dataset or captured rows and interface edits | Deliberate distribution of reviewed data |
| Shared project link | The shared project record readable by anyone who has its token | A reviewed cloud snapshot that can be unshared |

A blank release can still contain identifying text in its title, labels, choice values, formulas, template, credit or terms. Read those before distribution. To check first-run behaviour, open the file in a fresh browser profile. Standalone tools can restore earlier edits from browser storage using the tool title. Revoking a share link cannot retrieve copies someone already saved.

### Rust release inspector

Install stable **Rust with Cargo**. Save a numbered release under `exports/` as `survey-v1.html` and run either command. Cargo downloads the locked dependencies the first time.

```sh
npm run --silent inspect:release -- exports/survey-v1.html
npm run --silent inspect:release -- --require-blank exports/survey-v1.html
```

The [inspector](tools/release-inspector/src/main.rs) reads up to 64 MiB of UTF-8 HTML without executing it. It checks the version stamp against the embedded specification and state. It prints a JSON summary with the pattern, row source, row count, saved-state flag, declared inclusion choice and counts of fields, inputs and choice values. It never prints their contents.

| Exit | Meaning |
| --- | --- |
| `0` | The envelope parsed and the selected policy passed |
| `2` | Unreadable or unsupported file, malformed envelope, inconsistent blank stamp or invalid arguments |
| `3` | `--require-blank` rejected a release that opted into data inclusion, even if it currently has zero rows |

This is a format check. It does not authenticate the HTML, examine arbitrary scripts or certify the absence of private text. Plain HTML exports have no release stamp and are deliberately rejected.

## Architecture

The same [interface specification](src/lib/lab/types.ts) connects the layout engine, the renderer, the workbench and the release tools. An engine proposes a structure. The app validates field keys and binds dataset rows to that structure. The browser runs a fixed renderer inside a sandboxed frame.

```mermaid
flowchart TD
  A["Task and optional source"] --> B["Parse files or capture one public page"]
  B --> C["Local layout rules"]
  B --> D["Optional AI gateway"]
  C --> E["Validate three specifications"]
  D --> E
  E --> F["Bind rows and render in a sandbox"]
  F --> G["Compare and select a winner"]
  F --> H["Measure against a baseline"]
  G --> I["Versioned HTML"]
  H --> J["Trials CSV"]
  I --> K["Rust release inspector"]
  J --> L["Java trial report"]
```

### Code map

| Component | Start here | Responsibility |
| --- | --- | --- |
| TypeScript and React | [Routes](src/routes) · [Lab components](src/components/lab) | TanStack Start pages, terminal, workbench, gallery, sharing and trials |
| TypeScript engines | [Run lifecycle](src/lib/lab/engine.ts) · [Local](src/lib/lab/local-engine.ts) · [AI](src/lib/lab/generate.server.ts) | Capture, generation, validation, receipts, cancellation and per-agent request counts |
| TypeScript data model | [Types and limits](src/lib/lab/types.ts) · [Normalisation](src/lib/lab/normalize.ts) · [Releases](src/lib/lab/evolve.ts) | Spec checks, real data binding, revision differences and release contents |
| CSS | [Lab styles](src/styles.css) · [Embedded styles](src/styles/embedded.css) | Paper and ink theme, terminal, responsive layouts and styles bundled inside each exported interface |
| Runtime | [Document builder](src/lib/lab/sandbox.ts) · [Browser runtime](src/lib/lab/runtime.js) | A small, dependency-free JavaScript renderer shared by previews and downloaded HTML |
| Java | [TrialReport.java](tools/trials/TrialReport.java) · [App calculations](src/lib/lab/stats.ts) | Read CSV and calculate the same metrics outside the browser |
| Rust | [Inspector](tools/release-inspector/src/main.rs) · [Cargo lockfile](tools/release-inspector/Cargo.lock) | Check the versioned HTML envelope and report data inclusion |
| Storage | [Browser store](src/lib/lab/store.ts) · [Cloud sync](src/lib/lab/cloud.ts) · [Database migration](drizzle/migrations/0000_lab_storage.sql) | Guest storage, per-account caches, ownership, membership and revocable links |

### What happens during a run

1. **Read.** A file is parsed in the browser. A URL goes to the server reader. The reader requests one public HTTPS page, checks redirect targets and extracts text, headings and links. It does not log in or run page scripts.
2. **Arrange.** Local mode uses field types and repeated values. With AI enabled, the server asks the gateway for structured specifications. Model output is treated as data.
3. **Bind.** The app normalises the specifications. Dataset-backed versions reference columns by key. [`bindRows`](src/lib/lab/normalize.ts) attaches the imported rows when displaying or exporting a version.
4. **Try.** The preview frame uses a restrictive content policy. It reports supported checks, activity and timing to the parent. A skipped check is shown separately from a pass.
5. **Choose.** Keep a winner, fork it for a separate line of work, or release it. AI-enabled actions can apply a follow-up, combine selected features, challenge a winner or attempt to repair failed checks. Review each result yourself.

### Input and storage limits

| Resource | Limit in this version |
| --- | --- |
| Task and follow-up instruction | 2,000 and 800 characters respectively |
| Imported file, including a JSON backup | 1,500,000 bytes |
| CSV, TSV or JSON dataset | 500 rows, 30 columns, 400 characters per cell |
| Pasted input | 60,000 characters |
| Captured evidence | 14,000 text characters, 60 headings and 80 links |
| Public page fetch | HTTPS on port 443, up to 4 redirects, 12-second timeout, 1,500,000 response bytes |
| Agent history | Up to 12 retained revisions and 12 remembered instructions |
| AI dataset sample from the app | First 8 rows, up to 160 characters per cell, plus filename, column names and row count |

Text files and Markdown are accepted as evidence. A page requiring a login or browser rendering may yield little usable content. Paste text you are allowed to use or import a structured file. Check truncation notices before drawing conclusions. A large backup can exceed the import limit, so verify that important exports reopen before removing their originals.

## Optional services

Start with the defaults. Add only the integrations you intend to use. The [environment template](.env.example) contains no credentials.

```sh
cp .env.example .env.local
```

Vite exposes `VITE_` values to the browser. Restart development or rebuild after changing them. Supply server secrets to the server process through its environment. A running Node build does not automatically load the development environment file.

| Setting | Where | Purpose |
| --- | --- | --- |
| `VITE_LAB_AI` | Build | Set to `true` to expose gateway-backed generation |
| [AI gateway credential](.env.example) | Server only | Set the server key shown in the environment template |
| `VITE_SUPABASE_URL` | Build | URL of the Supabase project you control |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Build | Public client key for that project |
| `SUPABASE_URL` | Server | The same project's backend URL |
| `SUPABASE_PUBLISHABLE_KEY` | Server | Check an existing browser session during a one-time migration |
| `LAB_TRUSTED_ORIGINS` | Server | Extra exact HTTPS origins, comma-separated. Include the port if nonstandard. No paths or wildcards. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Privileged credential for the wallet session and storage handlers. Keep it in the server environment. |
| `LAB_OPERATOR_WALLET` | Server | Public address of the primary wallet authorised to use private integrations |
| `LAB_API_KEY` | Server | Separate optional SDK bearer for automation |

### Accounts, sync and sharing

**Try the lab as a guest** to keep your work in this browser. To sync across devices, open [Connect Wallet](https://lamoo.app/auth), choose your wallet and check the domain, action and address before signing the message. Sign-in never requires a transaction, transfer or seed phrase. Make a backup of any local work before changing devices.

- **Existing work** — Before an unused wallet signs in for the first time, open the browser with your active earlier session. Choose **Earlier account found → Move account to** and sign. The account keeps its private ID. A normal first sign-in creates a separate account. Once the earlier session expires, this self-service transfer is unavailable.
- **Agents** — Each saved agent has a stable ID. My work shows the active wallet. Guest work stays separate until you explicitly import it.
- **Team trials** — Invite a teammate's public wallet from an experiment. Contributors can record trials and reviews. Observers have read access. Only the invited wallet can accept. Revoking an accepted wallet invitation removes its membership. Revoking an old-style team link only stops future joins.
- **Reports** — After a trial, choose **Sign and export report**. Anyone can open **Enterprise → Verify a signed report** and check the file locally. Check the signer against a known address. A valid signature authenticates the exported contents. It cannot establish the accuracy of a trial.
- **Recovery** — While signed in, choose **Add a recovery wallet**. Keep your primary wallet connected and use a second wallet app with an unused address. Both must sign. To restore access, sign out, open **Recover the account**, then sign with the backup and an unused new primary. The same private ID retains its work. Earlier sessions end. Update the server setting separately if changing the operator. Without a registered backup, a lost primary cannot be replaced here.

#### Set up the server

1. Read the [access map](drizzle/README.md). Apply the [database migrations](drizzle/migrations/) in numerical order to a fresh Supabase project. On an existing installation, apply only pending migrations. Schedule `0002` together with the wallet release since it removes the earlier browser API grants. Keep the server migration endpoint available to existing sessions.
2. Configure both public values for the build, then add the server variables above to the runtime. A guest-only build can leave the settings empty.
3. Restart the app. Create a private test project, open it from a second browser signed in with the same wallet and confirm a different wallet cannot see it.
4. Share a non-sensitive release. Check the link while signed out, revoke it and reload. Test a wallet invitation with a teammate and remove that member to check access again.

Guest data and account caches are separate. Signing out clears the active account cache on that browser. Sync compares timestamps for each saved record, so simultaneous edits to the same record can overwrite one another. Export a backup before moving important work. Sharing a **project** exposes more context than sharing a **blank release**. Anyone with the project link can read the shared record. A team invitation requires sign-in.

#### Check wallet access on a disposable installation

Use `npm run dev -- --port 8080` for local development. Only the development server accepts plain HTTP loopback on port 8080. For a production build, use HTTPS. Production accepts `https://lamoo.app` and the additional origins explicitly configured on the server. The wallet signs a one-time message bound to the origin, operation, address and expiry. Sessions expire after seven days. Connect alone does not authenticate a user.

1. Run [check-wallet-access.sql](tools/check-wallet-access.sql) after the migrations against a disposable database with an admin allowed to set the service role. It checks permissions and rolls back a recovery conflict.
2. Start the compiled app with that disposable database. Put a trusted HTTPS proxy in front of it on loopback. Add that exact origin, for example `https://127.0.0.1:54543`, to `LAB_TRUSTED_ORIGINS`. If needed, set `NODE_EXTRA_CA_CERTS` to the local CA certificate.
3. Run `node tools/check-wallet.mjs https://127.0.0.1:54543`. The script uses fresh signing keys, creates database records and exercises team roles, private sync, recovery and sign-out. Discard the test database afterwards. Never point this test at a production database.

### AI and network boundaries

The [server endpoint](src/routes/api/lab/generate.ts) returns HTTP `503` when AI is unconfigured. A configured run can send the task, remembered instructions, selected interface structures, captured text, a dataset sample and relevant check results. The configured model is defined in [generate.server.ts](src/lib/lab/generate.server.ts). Check that your gateway provides access to it.

An individual agent starts with a cap of five AI requests. The app counts a request when it is dispatched, including one cancelled afterwards. Local layout runs consume none. Enterprise generation is separate. This browser-side counter cannot enforce a service-wide spending limit.

Before exposing a deployment to other people, add access controls and rate limits for the generation endpoint and page reader. Restrict server egress to permitted public destinations. The reader checks addresses and redirects, but a DNS check and a later connection are separate operations. Review the environment and provider settings before supplying private material.

## Verification

Use Node 24, Python 3.11 or newer, JDK 21 and stable Rust with Cargo, rustfmt and Clippy for the complete suite. Run from the repository root after `npm ci`.

```sh
npm run typecheck
npm run lint
npm test
cargo fmt --check --manifest-path tools/release-inspector/Cargo.toml
cargo clippy --locked --all-targets --manifest-path tools/release-inspector/Cargo.toml -- -D warnings
npm run test:tools
npm run test:sol2lean
npm run build
npm run test:preview
```

- [Application tests](src/test) cover routing, storage, local runs, evidence, comparison logic, export behaviour and regression cases.
- [Cross-language tests](tools/contracts.test.ts) create CSV and HTML with the app's own serializers, launch both command-line tools and check the results. Temporary files are removed at the end of the suite.
- [The production check](tools/check-preview.ts) starts the compiled server on a temporary loopback port. It requests nine pages, checks the stylesheet and original image bytes, and confirms that the unconfigured AI endpoint declines the request.
- [GitHub Actions](.github/workflows/ci.yml) runs the checks on pushes to `main`, pull requests and manual runs. It has read-only repository permissions and no deployment step.

The default checks use no live AI or database credentials. Test account isolation, invitations, sync and provider access against your own configured environment before a rollout.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| The button says **Run locally** | This is the default. For AI, check the public flag at build time and the credential at runtime. |
| The lab looks empty after a restart | Check the browser profile, host, port and account scope. Use **Import** to reopen a backup. |
| A page cannot be captured | Check that the URL is a public HTTPS page. For restricted or script-rendered pages, use an authorised text or file export. |
| The report rejects a spreadsheet | Download **Trials CSV** from Enterprise. A dataset or comparison export has a different header. |
| The inspector cannot find a stamp | Use **Release winner**. The ordinary HTML export has no numbered release header. |
| `java` or `cargo` cannot be found | Install a full JDK or stable Rust as appropriate and reopen the shell. The web app runs independently of both tools. |

## Working from a clone

The default branch is `main`. Check [Verify the lab](https://github.com/Velvet-Integers/--lamoo/actions/workflows/ci.yml) for the results of the latest push. Keep environment files, exported data and personal backups outside version control.

This repository includes no project-wide open-source licence for the code or cow artwork.
