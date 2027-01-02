# Lean 4 launchpad on devnet

For the real-SOL deployment, see the [mainnet operator guide](mainnet.md). All examples and transactions below use devnet.

[Open the launchpad](https://lamoo.app/launch) · [Read the policy](../public/launch/Policy.lean) · [Inspect the guard](../tools/launch/guard.c) · [Transaction log](../tools/launch/receipts.json)

Use **Solana devnet** for this exercise. You can inspect and reproduce checks without signing in. Signing requires a compatible Wallet Standard wallet with Solana devnet transaction support. Use test SOL from the [Solana faucet](https://faucet.solana.com/). The lab never asks for a seed phrase or signing key.

## A five-minute trial

1. Open **New launch**. Enter a name and ticker, select **Vesting** and raise the permanent liquidity floor from 75% to 100%. The proof panel marks the failed promise. A blocked proposal cannot mint through the guard. Funding one deliberately makes its bounty immediately claimable.
2. Set the floor back to 75%. Scrub the **Rug Time Machine** from day 30 to day 36. A 30-day cliff is followed by ten six-day periods. The first 2.5% becomes available on day 36. On day 90, 25% is unlocked.
3. Run **AI Crash Tests**. Compare selling before the final buy and attempting the same sale after it. A full curve can close while migration is delayed. Read the sequence, price drawdown and locked share together.
4. For a live test, connect a devnet wallet and review the simulated balance change. Open the passport with a 60-second window. After review, launch with the same wallet or retire the record. Both paths refund the bounty for passing terms. Each passport permanently reserves 0.003 devnet SOL. Transaction fees and token account rent are separate.
5. Share the passport address. Check the mint, supply, authority state and curve. Buy or sell using a fresh quote. At the target, the **Review migration** action creates a DAMM v2 pool. The signer pays for account creation. Once migrated, the passport verifies the destination and displays its live balances. The curve trading controls close.

A wallet other than the creator can select a failed rule and submit its index. The program checks that bit against the stored verdict. The first successful claimant receives the full bounty and the passport closes. Failed terms stay challengeable after the countdown. A claim concerns one of the four rules in the model. It does not cover arbitrary software defects.

## What the proof means

[Policy.lean](../public/launch/Policy.lean) proves that a zero verdict satisfies four promises about supply, base fees before and after migration, permanent liquidity, and the minimum hold on principal. It also proves a bound on early exits. The rule table enumerates 324 combinations of three immutable profiles and public promises. There are 51 passing cases. Changing a promise selects a new case. Editing a sealed record requires opening another passport.

| Meteora configuration | SPL supply | Fixed base fee | Graduation target | Initial LP principal |
| --- | ---: | ---: | ---: | --- |
| Vault | 1 billion | 1% | 0.10 SOL | 100% permanent |
| Vesting | 100 million | 0.5% | 0.20 SOL | 75% permanent, 25% vests |
| Liquid | 10 million | 1.5% | 0.15 SOL | 50% permanent, 50% available immediately |

Percentages describe the initial position. Meteora rounds liquidity to integer units. The current pool can change after migration. Vesting starts at migration, independently of the passport creation date. The timeline concerns liquidity principal. Fees may be collected separately. Every profile uses six decimals, wrapped SOL as quote, fixed supply and the immutable SPL token authority setting. The creator receives the configured creator trading-fee share. Network and protocol fees still apply.

The native Lean build emits a decision table. Its source, profiles and table have one digest. The generated C header includes the verdicts and exact configuration account hashes. Solana enforces the selected verdict without running Lean in the transaction. The client also checks the deployed program bytes and decoded account fields, and exports a native Lean theorem for each selected case.

A launch transaction places the Meteora pool creation immediately before the guard. The guard checks the program ID, configuration, creator, name, ticker and passport metadata URI against the runtime instructions account. A failed final check rolls back pool creation. Passport ownership, the actual SPL mint, both pool addresses and the current DAMM v2 fee are checked when the passport is read. Anyone can issue an unrelated token with a similar name. Always compare the mint.

The proof applies to the integer policy. It does not prove the compiled guard, the Meteora programs, every possible transaction, or future market behaviour. The guard is upgradeable. The app blocks transactions on an unexpected program digest. Independent checks still depend on the devnet RPC and the loaded app version.

## Reproduce the result

Run from the repository root with Node 24 and the committed dependency lock.

```sh
npm ci
npm test -- --maxWorkers=2
node tools/launch/verify.mjs
```

The read-only verifier checks the devnet genesis, deployed bytecode, the configuration commitments, all six public records, four mints, DBC and DAMM v2 account derivations and finalized transaction statuses. No signer is loaded. Public RPC rate limits, missing history or a devnet reset can interrupt a live check. The separate [offline evidence](../tools/launch/devnet.json) captures nine accounts at a finalized slot. Only tests import that snapshot. The production directory reads chain accounts directly.

To reproduce the native decision table, put Lean 4.36.0 on PATH. The second command additionally requires Anza platform-tools v1.59 with its LLVM bin directory in SBF_BIN.

```sh
node tools/launch/prove.mjs --check
sh tools/launch/build.sh
```

Compare the binary digest with [deployment.json](../src/lib/lab/launch/deployment.json). The [published guard](https://explorer.solana.com/address/G4BMaNrf3Zc3VmJwK1s7iToQ7K3yfQMEfKweSaJFRorG?cluster=devnet) uses the strict sBPF v3 format. The build does not deploy or upgrade the program. A changed policy requires a fresh binding to the deployed guard. You can also download the specific proof in any passport and run it using Lean 4.36.0.

## Metadata and hosting

The mint URI contains the passport public key encoded as 64 lowercase hex characters. The public metadata handler accepts no arbitrary RPC methods or URLs. It resolves the record from devnet, checks the owning program and policy digest, and requires launched status. It uses the same cow image as the hosted gallery.

If the public RPC refuses a server request, the handler can use the server's existing Helius configuration to read a fixed list of launched Lamoo guard records. The fallback request is independent of user input and cached for 30 seconds per worker. Browser reads and wallet transactions use public devnet RPC. A provider outage can delay checks. If confirmation is unclear, check the transaction signature before retrying.

## Crash-test method

Two deterministic searches use an upper confidence bound to pick the next action in a six-step sequence. One searches for peak-to-trough price moves and the other searches for unavailable exits when graduation stalls. Each explores 256 paths with exact integer curve calculations and the configured static fee. Buys are sized against the migration target. Sells use the trader's acquired inventory. The migration outage is a hypothetical scenario. The results represent outcomes found within this search budget. They give no probability or guarantee of safety.

## Public devnet runs

These links refer to real test transactions. Both the bounty creator and claimant were controlled test wallets. The blocked Tide and launched Tide have distinct passports.

- [First Light](https://lamoo.app/launch?passport=7ziVosRnMF4YgYNy411sZzuadY53x5FcGCWsrWr7eWCR) · [open](https://explorer.solana.com/tx/23N2DbeCjYdGSJWBCaTHDv7zMMPvhCW4rVBFwXMyH6JnT9KoMebjJBhDyAGrVd29SWnF1nRWM93mDnR9C3vyCX3B?cluster=devnet) · [launch](https://explorer.solana.com/tx/62dGfLiU5yn1kQPjpbZPrGaPPwmUh29icYaGCpvAVUtWVvw4i6Fw1dFogbGwr7tEcyb6EYF6WJmkTeEuTMaRSfau?cluster=devnet) · [buy](https://explorer.solana.com/tx/29UaraELGmtEj3aSfJn7RSaFT3p6nU3U1sN5NcJ1tSzzFFbj5fygjttXXEhxGDQkkj1wpGvFZGdYSr4EyMaCU8GP?cluster=devnet) · [sell](https://explorer.solana.com/tx/3B8gumPHJvVcogwGPWvchJAjnsYLwE9CJFfVTRANMRHbpcwvMjaxhoC7mjx5PEgxt39ZFb14sbxFtcXQBYb3PJ5e?cluster=devnet) · [fill](https://explorer.solana.com/tx/3Xai27kzhp7z2dk3yxLDxaAHN2pAswjRPr1CaZHVCw6c2h3WK3FAySVt52YRuXY8ym2TNKUz4uziJWCoXmni6N8C?cluster=devnet) · [migrate](https://explorer.solana.com/tx/5qnM4xP5hTMxK5RWyZwvb8b8aqrp9bBh8eN1eej7frVhVD9gxo9nvWbSpp21j691L4buUymsmb1hQ7t8sBA21dSR?cluster=devnet)
- [Eclipse](https://lamoo.app/launch?passport=ASRXWg4rR6bkSvxa4fsGeZp96YhCvDHkbWMphREdFXpB) · [open](https://explorer.solana.com/tx/Nw2wk3FpQi7ovVeDWH2xud7dNaGoefcvvqtSyCt9NidNXKq4XLJE1H6mWBx2ftKNBVRipj647rahA6tMDrZecMt?cluster=devnet) · [launch](https://explorer.solana.com/tx/4pw8YbZDqvQvNeDq9njDd5oDvBWpRCjHd6hk9NW5EST4XSyp5rLepUia3hYxgoXd6xBaBkRVPmqeMZifMdgS4tt?cluster=devnet) · [buy](https://explorer.solana.com/tx/4qYtYvw7LXy8oWFvufp8sb7KMzQqYWxNahPAHSaXp83iBiKD3qnDzrGDuh8tXhyg8QqkJUiFhgD8JjH7jmquoHFq?cluster=devnet) · [sell](https://explorer.solana.com/tx/4gqJQ7wUkTAwFuwb7EK8MygJgm2s5ETXcidwWorTvquY11PZDbgWZVYrUcsnkSNdW2VeY7tBmgo3DUp1YWeXRf6C?cluster=devnet) · [fill](https://explorer.solana.com/tx/bpro81EunQaaBoS5W9uRNAzc9Cfe2vjE6E17nh2JPurZ3MftT6X4kBNEAJZaQxwG7kTE98HPaK9uzKZcFewbmY4?cluster=devnet) · [migrate](https://explorer.solana.com/tx/47D1UmaaBFs9kBEz6D5P8aZnYwmPmqojk5NEXDwQTWHCewHarpVdQY8K7ACoLD76aYkrDKxCqTngtFw5dkBpSpaM?cluster=devnet)
- [Tide](https://lamoo.app/launch?passport=7kzSZswSF59MkiX3KSBwD59MyeXq2ififqvd1hhUWPFN) · [open](https://explorer.solana.com/tx/5WxEaurfX7wvknMAYfSAoP8cFc1QDLL8eembJSf3suFaXGwdt4ZaTrTaB2mSN4sJqFtaFZRJKURLj9uHZwqwuDLE?cluster=devnet) · [launch](https://explorer.solana.com/tx/5fLH9jtCtMwmk558Uo1HcpM2sMUviAT5PNCUv3NMV7zcFDdPJZ8CURCkLT7wDJm6iu1r4EKLvodycvYGZh247CHc?cluster=devnet) · [buy](https://explorer.solana.com/tx/5ZzkVksfkbDohkATPJdUWVoCJHuU1DHN64J5Cmwszgptr3pnEyGfkUAKfhjnfBD9zrLzUSupv4AnjAcGnChXaMuo?cluster=devnet) · [sell](https://explorer.solana.com/tx/63orEZevw2FKEq3rUbAB1HqC4qsnWiMtUQYkVYTnBNQhjwugMLrz8BJQUH7VHRHdJzHikumPzCdYwMZYKoYsS4Wd?cluster=devnet) · [fill](https://explorer.solana.com/tx/2ap334tByDSaX39SCxHaBYLpAayrEPZ7K9zdPh4bvqiFxXn8t9iwvtQZg7k9hSJpTYxCPLAVphCLy5NTYVn3MoWV?cluster=devnet) · [migrate](https://explorer.solana.com/tx/5DKThkvrqVSYX1AVnaytr9gkk3JYVUUMcWM9v8QWC3Phs3oCGWa54GS8wj4e7JB49B4K1vzhfMdPHQZDGDbsi4ds?cluster=devnet)
- [Tide · blocked](https://lamoo.app/launch?passport=79CcvzVCJAyGWDm7dorjkNryAXLmZuHEN9jPPevVkhkJ) · [open](https://explorer.solana.com/tx/4WKt2GYqxJgfQyVod7MVNbvZJ89NCT54cDNoZQUf7Dw9gKfow7kE76ymZz3H1voTuCth6Anr4UhJjS21Hqyq5WUs?cluster=devnet) · [claim](https://explorer.solana.com/tx/3Qkr8FB38WVLcGcwVJps6LTTeTanrGn81YTJTGRGcc8RXDYC8Yofye2o3AnFQ8EpE5Fhx3eLacV2qrRsHmDGFEGi?cluster=devnet)
- [Recall](https://lamoo.app/launch?passport=DhysyBvnDS23CxCYrVo6GoAjD68R7FhoGTD6G1K9Sd4M) · [open](https://explorer.solana.com/tx/4rKi3pUrZ16TeKEtYRshtg8vug1GQ2tsy5B7kiRWvenp8T1NnEd3eMoNrNAgmto6gEAimE6CsUj3ub6LPokFVwHq?cluster=devnet) · [retire](https://explorer.solana.com/tx/5BA2Ja5hi8SY2GLp5xyAdFghM9gG897WHXGg9WthBvjUxdJukeaviVK81Mu8txUrQaKZRerKEcPXxC75eqL8G6hV?cluster=devnet)
- [Open Lab](https://lamoo.app/launch?passport=HwQABURgBW5pi5qdrrrou7FhNSU8NjE3jc6CrKZkpUej) · [open](https://explorer.solana.com/tx/5FN1GJMKm7pcv8e1s4DrDAZ4M5NjWBZKsDRDGsF6afvX6nEqSJTM6UNWGqfdL3CwJHNbjUjzWprARaM6LD4D6WTg?cluster=devnet) · [launch](https://explorer.solana.com/tx/8n8PCLNcb7wrs2PkYTYjsaetFbYjzGpAkNBH8cAbiuEFeqoY72wZBmvppPZAaQaGrLCCX5PPR6sVMqRuzbTecrQ?cluster=devnet) · [buy](https://explorer.solana.com/tx/2AFVrocRYARGFop5VBnSQs5UsPdZ8ERcJ9836WXJ5bVQF6vaHiW7PMkeXAWbNXkK6CoKHHXxDm3dNh7nokn2f8mu?cluster=devnet)
