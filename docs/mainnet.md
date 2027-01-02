# Lamoo mainnet launchpad

[Check deployment on lamoo.app](https://lamoo.app/launch?network=mainnet) · [Release plan](../src/lib/lab/launch/mainnet.json) · [Guard source](../tools/launch/guard.c) · [Devnet exercise](launch.md)

The mainnet page reads finalised state from Solana. Anyone can check it without a wallet. Only the designated operator can complete setup in Lamoo. The app keeps public launch controls closed until the expected program, upgrade authority, registry and all three Meteora Dynamic Bonding Curve configurations pass verification. Website publication alone says nothing about the current on-chain stage.

## Release identity

| Role | Address or SHA-256 |
| --- | --- |
| Payer, registrar and upgrade authority | `42icp16Rn22oX767i6Wv1BDYWnQf2ZsX72i3uEB1RjWy` |
| Guard program | [GE7oaJW5TcAsUHm7thFLnt8PechSS9vF5v29reS5RPfK](https://explorer.solana.com/address/GE7oaJW5TcAsUHm7thFLnt8PechSS9vF5v29reS5RPfK) |
| Upload buffer | `HMUuPCMBvyMYPj13tEKyXYnm7ZrU4Ej2h3yH3BNUCCPu` |
| Curve registry | `CKxK65FhwhZ4G2NanfhfiXYQZwjkPn3hUtztjUJHbnBV` |
| Guard image, 7,784 bytes | `7fd22d2d1684068089a57a35df644c4562586941962df842a67eacd6d20e9a60` |
| Certified policy | `80762efdabeeba26d436f86ed2178eceb84f6cbd89a43cdca301b4996d5ce321` |

The operator retains upgrade authority. A future upgrade can change what the program does. This client checks the expected authority and executable bytes before asking for a signature and before submission. Review changes independently before accepting a different release.

## Operator walkthrough

1. Open the [mainnet page](https://lamoo.app/launch?network=mainnet). Expand **Check release addresses**. Match the payer, program, registry and guard digest with the table. Check **Upfront balance needed** against the balance of the operator’s own wallet. Fund only that wallet. The page requests no seed or private key.
2. Switch a Solana Wallet Standard wallet with transaction signing to mainnet. Use the launchpad’s **Connect** button and select the operator address. The site account login is separate. Press **Refresh checks** after funding.
3. Choose **Review step**. Inspect the operation, network, simulated wallet change, record address and message hash. If the details are correct, acknowledge the real SOL cost, choose **Sign & submit** and inspect the wallet prompt. Decline unexpected changes or charges. Each review expires after 55 seconds.
4. Wait for finalisation before the next review. Step 1 creates the upload buffer. Steps 2 through 10 write nine chunks. Step 11 deploys the program and reclaims the temporary buffer balance. Steps 12 through 14 create and register Vault, Vesting and Liquid in order. Each registration is atomic with creation. The browser generates the additional configuration signer for that transaction.
5. Refresh after the last registration. Check the three addresses and profile terms in the launchpad. The setup flow does not launch a token, fund a bounty, buy into a curve or migrate liquidity.

**Budget.** Lamoo queries rent and signature fees. The upfront estimate allows for the upload buffer, program and program data before the buffer is reclaimed. Remaining net cost accounts for that credit, registry rent, three configurations and remaining signatures. Existing account balances and later fee changes can affect actual spend. A failed transaction can still cost a network fee. Review each individual simulation.

**Interrupted setup.** The browser saves a pending signature and its block height limit before submission. Use **Check signature** if confirmation stalls. Look up the original signature on [Solana Explorer](https://explorer.solana.com/) and refresh before creating another review. No automatic resubmission occurs on reload. A fresh browser can reconstruct the next step from the finalised buffer, deployed program and registry. An unexpected owner, program image or curve hash stops setup. A wallet that changes the reviewed instructions, even for a priority fee, requires a fresh review. Never approve an unfamiliar replacement transaction.

## Curve terms

| Profile | Fixed supply | Base fee before and after graduation | SOL reserve target | Initial liquidity principal |
| --- | ---: | ---: | ---: | --- |
| Vault | 1 billion | 1% | 200 | 100% permanently locked |
| Vesting | 100 million | 0.5% | 400 | 75% permanently locked, 25% vests |
| Liquid | 10 million | 1.5% | 600 | 50% permanently locked, 50% immediately available |

Targets measure the wrapped SOL quote reserve. Sells can reduce that reserve. Reaching the target closes curve trading. Migration requires a separate transaction and a payer for new accounts. The passport checks the derived DAMM v2 pool, owner, mint pair, active liquidity, permanent liquidity and fee settings after migration. Liquidity amounts use integer units. The initial allocation and the share of a pool that remains locked today can differ.

Vesting starts at migration. A 30-day cliff precedes ten six-day periods. Each period releases 2.5% of the original principal, starting on day 36. Fees are separate from principal. The configuration sets the creator trading fee percentage to 100, leaves dynamic fees off and sets the pool creation fee field to zero. Protocol fees and network charges still apply.

A passport reserves 0.003 SOL and escrows a bounty of 0.001 to 1 SOL. A failed promise lets a different wallet claim the bounty immediately and prevents a guarded launch. A passing creator can launch or retire the proposal after the review period and recover the bounty. The reserve stays with the record. The guard requires the matching Meteora pool creation immediately before launch in the same transaction. If the guard rejects it, the pool and mint creation roll back.

## Reproduce the checks

Use Node 24, Lean 4.36.0, Python 3 with a virtual environment, and Anza platform-tools v1.59. Set `SBF_BIN` to the LLVM bin directory and put `lean` on PATH. Run from the repository root.

```sh
npm ci
npm test -- src/lib/lab/launch
bash tools/launch/mainnet/build.sh --check
python3 -m venv .native/launch/venv
. .native/launch/venv/bin/activate
python3 -m pip install solders==0.29.0
bash tools/launch/mainnet/rehearse.sh
```

The build derives seeded addresses, checks the hashes of the three reference accounts, runs the [Lean policy](../public/launch/Policy.lean) and compares the rebuilt executable byte for byte. The policy enumerates 324 combinations with 51 passing outcomes. Its four promises concern supply, base fees, permanent liquidity and the minimum hold on principal. The deployed guard uses the certified table. Lean runs at build or individual proof verification time.

The [rehearsal](../tools/launch/mainnet/rehearse.mjs) reads finalised mainnet programs and supporting accounts, checks the pinned DBC, DAMM v2 and Metaplex executable hashes and executes the transactions inside a disposable LiteSVM ledger. An RPC outage or a changed binary stops the run. Inspect any upstream change before updating the pins. The three [reference configurations](../tools/launch/mainnet/curves.json) are byte snapshots produced by executing Meteora’s program in the VM. The public app reads registered accounts from Solana.

The VM skips operator signature verification for the 14 local setup transactions. It then enables signature verification and uses fresh local keys to exercise the wallet checks, bounty settlement, premature launch rollback, retirement, buys, sells, graduation and migration on all three profiles. The harness needs no operator secrets and never broadcasts. Its ledger balances, clock and rent model are local. It cannot establish that a browser wallet will sign or a live mainnet transaction will land.

The policy proof covers only the modelled promises. It gives no assurance about market price, exit availability, future upgrades, RPC reliability or third-party program changes. This release has no independent audit included.
