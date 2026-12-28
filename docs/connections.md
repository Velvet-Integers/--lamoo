# Connect the lab

[Open Connect](https://lamoo.app/connect) · [JavaScript client](../public/sdk/lamoo.mjs) · [Verification tests](../tools/connections.test.ts)

The desk operates on your active lab project. Import previews a sheet before saving anything. Choose the project, compare three designs, inspect their controls and pick a winner in the workbench. Review shows exactly which fields can leave the project. The developer tab also accepts a task without an account.

## Access and credentials

Put values in Lovable Cloud **Secrets** or the Node server environment. Do not use a `VITE_` prefix for secrets. After changing settings, refresh the server and use **Refresh** on Connect. A configured indicator only means the required settings are present. Complete a real operation to check access.

The server also accepts the existing Lovable secret names `Claude`, `BrowserBase`, `Helius` and `Nango` as aliases for their corresponding API keys. Use this exact capitalisation. A nonempty canonical key takes precedence. To revoke a credential, remove both versions. GitHub Actions uses its separate repository secrets.

| Feature | Settings | How to check |
| --- | --- | --- |
| Operator | `LAB_OPERATOR_EMAIL` | Sign in with that verified address. The banner should show an operator session. The server checks the access token with the project's Supabase Auth service. |
| Private SDK calls | `LAB_API_KEY` | Generate a random key of at least 32 characters, for example with `openssl rand -hex 32`. Use it only in a server process. Check that `status().operator` is true. |
| Blind model trial | `ANTHROPIC_API_KEY` and either the hosted `LOVABLE_API_KEY` gateway or direct `OPENAI_API_KEY` and `GEMINI_API_KEY` | Compare a working project with a brief and at least three requests left. Direct keys take precedence per provider. Optional model overrides are `ANTHROPIC_MODEL`, `OPENAI_MODEL` and `GEMINI_MODEL` without a gateway prefix. |
| Public Google Sheets | None | Use a published or publicly readable worksheet, including its exact tab name and an A1 rectangle with a header. Review the returned labels. |
| Nango | `NANGO_SECRET_KEY` | Allow environment access to create Connect sessions, list connections and proxy requests. Use a dedicated environment. Authorise from Import and refresh the account list. |
| Private Sheets | Nango integration ID `google-sheets`, override with `NANGO_SHEETS_ID` | Set the proxy origin to `https://sheets.googleapis.com`. Grant `https://www.googleapis.com/auth/spreadsheets.readonly` for imports, or `https://www.googleapis.com/auth/spreadsheets` for the optional decision append. Reauthorise after a scope change. |
| Excel | Nango integration ID `microsoft-excel`, override with `NANGO_EXCEL_ID` | Use a delegated Microsoft Graph OAuth integration against `https://graph.microsoft.com`. Configure delegated `Files.ReadWrite` for the workbook API and `offline_access` for refresh. Supply the workbook item ID and optional SharePoint drive ID. Use a supported work or school account. The lab requests a range read only. |
| Browserbase | `BROWSERBASE_API_KEY`, optional `BROWSERBASE_PROJECT_ID` override | The API can infer the project from the key. Inspect locally first. With permission to send designs and bound rows, launch a provider session. Compare results at 375 and 1280 px. |
| Helius | `HELIUS_API_KEY` | Use a project with `getTransactionsForAddress` access on mainnet. Select a finalised signature to request replay. |
| GitHub dispatch | `GITHUB_ACTIONS_TOKEN` | Optional fine-grained token restricted to this repository, with Actions write access. Open the workflow link and check the resulting job and its artifact. Manual dispatch also works from GitHub. |
| PostHog | `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_REGION` | Use a project-scoped query key with query read access and region `us` or `eu`. Supply the exact start and finish event names. |
| Slack | `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_CHANNEL_ID` | Grant `chat:write`, invite the bot to the channel, enable interactivity and set the request URL to `https://lamoo.app/v1/slack-action`. Optional `SLACK_REVIEWER_IDS` is a comma-separated list of member IDs. Without it, channel members may respond. |
| n8n | `N8N_WEBHOOK_URL`, optionally `N8N_WEBHOOK_KEY` | Activate a production HTTPS POST webhook. If using header auth, match `X-Lab-Webhook-Key`. Confirm the execution in n8n by its delivery ID. |

Set the OAuth redirect URI supplied by Nango in both provider consoles. Use the configured root origins above, with no API version in the base path. The proxy paths already include it. Each user's Nango connection must have the matching server-assigned `lab_user` tag. The service bearer operates in its own account scope. Revoking connections is managed in Nango or the provider account.

## What gets sent

- **Import** reads up to 30 columns and 500 data rows, plus the header. A cell is limited to 400 characters. Review truncation notices. An import is a snapshot. When signed in, saving creates a project in the existing private sync flow. A public Google sheet must be accessible without cookies.
- **Compare** sends the task, column keys and count of rows. Remove sensitive text from the brief and headers first. Three requests count against the project cap at dispatch. Models are shuffled only after three valid results arrive. If any fails, the app gives an error. Other providers may still charge. The workbench hides identities until selection. API clients and project exports can inspect the mapping, so this is a presentation blind, unsuitable for adversarial adjudication.
- **Inspect** opens disposable sandbox copies. The cloud option sends the rendered documents, including bound rows, to a new Browserbase session. Session recording and logs are disabled in the creation request. Both modes run the offline self-tests, check for horizontal overflow and exercise an available control. These checks do not establish that a human completes the intended task. Use timed trials for that.
- **Observe** requests counts of distinct people whose first start precedes their last finish within the window. A window with no starters has a null completion rate. This is a two-event, person-level measure. It cannot establish why people left.
- **Replay** reads addresses and requests a GitHub workflow for a selected public signature. The optional daily watch needs a separate Actions secret `HELIUS_API_KEY` and repository variable `LAB_PROGRAM_ID`. On scheduled runs it selects the newest successful finalised signature for that address. It may repeat a signature or miss intervening ones. With no program set, the existing reference replay still runs. Historical state must be available to the existing replay engine. Review its artifact to assess the actual execution.
- **Review** sends only project name, revision ID, winning letter, design title and counts of passed, failed and skipped workbench checks. Slack buttons update the advisory message after signature, age, channel and reviewer checks. They cannot release an app. n8n is a separate manual trigger. Its receipt confirms webhook acceptance. Check downstream actions separately. Sheets can append one row to an existing decisions tab after confirmation. Each action is independent. Verify the destination before retrying a timeout, as retries may duplicate a delivery.

## API v1

Download [lamoo.mjs](https://lamoo.app/sdk/lamoo.mjs) and import it in Node 24. The SDK uses JSON and throws an error with a numeric `status` on unsuccessful HTTP responses. It does not retry. Use trusted server code for operator calls. Cross-site browser POSTs are rejected. Requests are limited to 2,000,000 bytes. Only `GET /v1/status` and `GET /v1/results` use GET. All other routes use POST with JSON, except the Slack callback.

```js
import { readFile, writeFile } from "node:fs/promises"
import { Lab } from "./lamoo.mjs"

const lab = new Lab({ baseUrl: "https://lamoo.app" })
const csv = await readFile("docs/gallery-inventory.csv", "utf8")
const { specs } = await lab.generate({ task: "Find a frame by its stage", csv })
const { html } = await lab.release({
  spec: specs[0],
  author: "Gallery team",
  includeData: true
})
const bundle = await lab.evidence({ files: { "gallery.html": html } })
if (!(await lab.verify(bundle)).valid) throw Error("Digest mismatch")
await writeFile("gallery.html", html)

const { history } = await lab.results()
console.log(await lab.replay({ signature: history.signature }))
```

For the private SDK pass `apiKey: process.env.LAB_API_KEY` to the constructor on your server. A signed-in web client instead supplies its session bearer. Configure rate limits at the deployment edge before offering high-volume use. Public compute routes process supplied data on the lab server. For offline or confidential data, use the local workbench.

| Endpoint under `/v1/` | Input and result |
| --- | --- |
| `status` | Public configuration flags and caller privilege. No credentials. |
| `generate` | `{task, csv?}` uses deterministic local patterns. Operator mode `{mode:"blind", task, dataset?}` returns shuffled specs, provider names by index and elapsed milliseconds. Dataset metadata takes `name, columns, totalRows, sample:[]`. |
| `challenge`, `evolve` | Operator only. Supply `task` and `base` containing one to three designs with rows removed. Add optional `evidence` as measured statements. Evolution requires an `instruction`. |
| `benchmark` | Send `trials` using the [lab trial fields](../src/lib/lab/types.ts), each with a unique ID. Optional `baseline`, `runsPerMonth`, `hourlyCost` produce an estimate alongside measured stats. |
| `release` | `{spec, author, licence?, includeData?}` returns offline HTML, a digest and release metadata. Rows are excluded by default. |
| `evidence`, `verify` | Send `{files}` mapping plain filenames to UTF-8 text, then send the returned bundle to verify. The digest check detects differences against the supplied claims. It does not authenticate their author. The Solana desk also offers Paperproof checks. |
| `results` | Returns the published build's captured observations and native receipt. This is a snapshot, independent of later Actions runs. |
| `replay` | `{signature, bundle?}` checks the matching published or supplied capture. For a fresh operator run send `{job:"replay", signature, confirm:true}`. A 202 means queued only. |
| `verify` | `{receipt, module, program, files}` checks the receipt against the port. Operator `{job:"verify", confirm:true}` queues the native Lean reference workflows. Use the local native runner for a custom program. |
| `public-sheet`, `connect`, `connections`, `sheet` | Use `{book,sheet,range}` for a public read. For OAuth send `{service}` with `sheets` or `excel`, open the returned link then list connections with `{}`. Private range reads also need `service, connection`, optionally `drive` for SharePoint. |
| `browser`, `analytics`, `history` | Operator only. Supply `{specs,confirm:true}`, `{start,finish,days}`, or `{address,limit}` respectively. Browser automation accepts validated designs only. |
| `slack`, `n8n`, `append-review` | Supply `{name,revision,winner,title,passed,failed,skipped,confirm:true}`. Google append also requires `book,sheet,connection` belonging to the caller. Other two require an operator. |

## Reproduce the checks

Run the commands in the [main README](../README.md#verification), including `npm run test:tools` and `npm run build && npm run test:preview`. The latter starts the production server on loopback with a temporary operator key, reads the real gallery inventory and published history, times a generation request and checks the resulting release. The provider checks in that suite exercise missing settings without contacting paid services. To check the CDP transport with a fresh local Chromium instance, point `LAB_TEST_CDP` at that instance's loopback browser WebSocket URL before running the tools suite. Close that test instance afterwards.
