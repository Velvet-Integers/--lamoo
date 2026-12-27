"""Read finalized Solana history, then run the same input through two local SVMs."""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
import os
import re
import struct
import tempfile
import time
import urllib.request
from pathlib import Path

from engine import ENGINE, PIN, SERUM, run, sha, timestamp, write_json

GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"
ORIGINAL = "b619b320e47eb51d1d858c3e93f13adc415bf96560427800a3916f8a857c593c"
LOADER = "BPFLoaderUpgradeab1e11111111111111111111111"
METHODS = {
    "getGenesisHash",
    "getSignaturesForAddress",
    "getTransaction",
    "getAccountInfo",
}
ARCHIVE = ENGINE / "phase1/corpus"


def rpc(method, params=()):
    url = os.environ.get("RPC_URL") or "https://api.mainnet-beta.solana.com"
    if not url.startswith("https://") or method not in METHODS:
        raise ValueError("Read-only HTTPS mainnet RPC required")
    req = urllib.request.Request(
        url,
        json.dumps(
            {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        ).encode(),
        {"Content-Type": "application/json", "User-Agent": "QuestionCow-Replay/1"},
    )
    for attempt in range(7):
        try:
            with urllib.request.urlopen(req, timeout=35) as r:
                body = r.read(20_000_001)
            if len(body) > 20_000_000:
                raise ValueError("RPC response exceeds 20 MB")
            obj = json.loads(body)
            if "result" in obj and obj["result"] is not None:
                return obj["result"]
        except (OSError, ValueError, KeyError):
            pass
        if attempt < 6:
            time.sleep(2**attempt)
    # RPC URLs may carry credentials. Do not log provider responses or exceptions.
    raise RuntimeError(f"Provider could not complete {method}. No result issued.")


def original_elf(pid):
    def get(key, enc):
        return rpc(
            "getAccountInfo", [key, {"encoding": enc, "commitment": "finalized"}]
        )["value"]

    prog = get(pid, "jsonParsed")
    if not prog or prog["owner"] != LOADER or not prog["executable"]:
        raise ValueError("This program is not a deployed upgradeable Solana program.")
    data = get(prog["data"]["parsed"]["info"]["programData"], "base64")
    if data["owner"] != LOADER:
        raise ValueError("Unexpected ProgramData owner")
    raw = base64.b64decode(data["data"][0], validate=True)
    if len(raw) < 109 or raw[:4] != b"\x03\0\0\0" or raw[45:49] != b"\x7fELF":
        raise ValueError("Invalid ProgramData layout")
    content = raw[45:]
    offset = struct.unpack_from("<Q", content, 40)[0]
    size, total = struct.unpack_from("<HH", content, 58)
    end = max(offset + size * total, len(content.rstrip(b"\0")))
    if end > len(content):
        raise ValueError("Truncated program ELF")
    return content[:end], struct.unpack_from("<Q", raw, 4)[0]


def fetch_record(sig):
    slot = sig["slot"]
    tx = rpc(
        "getTransaction",
        [
            sig["signature"],
            {
                "encoding": "json",
                "commitment": "finalized",
                "maxSupportedTransactionVersion": 0,
            },
        ],
    )
    payload = tx["transaction"]
    if (
        payload["signatures"][0] != sig["signature"]
        or tx["slot"] != slot
        or not tx.get("meta")
    ):
        raise ValueError("Transaction identity or slot mismatch")
    m = payload["message"]
    meta = tx["meta"]
    rec = {
        "signature": sig["signature"],
        "slot": slot,
        "blockTime": tx.get("blockTime"),
        "version": tx.get("version"),
        "signatures": payload["signatures"],
    }
    for k in (
        "recentBlockhash",
        "header",
        "accountKeys",
        "instructions",
        "addressTableLookups",
    ):
        rec[k] = m.get(k)
    for k in (
        "loadedAddresses",
        "err",
        "fee",
        "preBalances",
        "postBalances",
        "innerInstructions",
        "logMessages",
        "computeUnitsConsumed",
        "preTokenBalances",
        "postTokenBalances",
    ):
        rec[k] = meta.get(k)
    if meta["err"] != sig["err"] or not rec["accountKeys"] or not rec["instructions"]:
        raise ValueError("Incomplete transaction or conflicting outcome")
    return rec


def head(pid, anchor, maximum):
    page_size = min(1000, maximum + 1)
    new = []
    seen = set()
    while True:
        opts = {"limit": page_size, "commitment": "finalized"}
        if new:
            opts["before"] = new[-1]["signature"]
        page = rpc("getSignaturesForAddress", [pid, opts])
        if not isinstance(page, list):
            raise TypeError("Invalid signature list")
        for s in page:
            key = s["signature"]
            if (
                s.get("confirmationStatus") != "finalized"
                or key in seen
                or (new and s["slot"] > new[-1]["slot"])
            ):
                raise ValueError("Invalid order, repeated or unfinalized signature")
            if anchor and key == anchor["signature"]:
                if s["slot"] != anchor["slot"]:
                    raise ValueError("The archive anchor changed")
                return new
            new.append(s)
            seen.add(key)
            if len(new) > maximum:
                raise ValueError(
                    "History exceeds the configured limit. Refusing a partial replay."
                )
        if len(page) < page_size:
            if anchor:
                raise ValueError("Cannot connect RPC history to the pinned archive.")
            return new


def capture(pid, root: Path, *, archive=False, maximum=10000):
    if not re.fullmatch("[1-9A-HJ-NP-Za-km-z]{32,44}", pid):
        raise ValueError("Invalid program ID")
    if archive and pid != SERUM:
        raise ValueError("The built-in archive belongs to Serum Multisig only")
    if not archive and rpc("getGenesisHash") != GENESIS:
        raise ValueError("Refusing an RPC outside Solana mainnet-beta")
    sigs = []
    records = {}
    if pid == SERUM:
        with gzip.open(ARCHIVE / "msig-signatures.json.gz", "rt") as f:
            sigs = json.load(f)
        with gzip.open(ARCHIVE / "msig-transactions.jsonl.gz", "rt") as f:
            for line in f:
                r = json.loads(line)
                if not r.get("missing"):
                    records[r["signature"]] = r
        if len(sigs) != 7841 or len(records) != len(sigs):
            raise ValueError("Incomplete reference archive")
    if archive:
        elf = (ENGINE / "programs/elf/v0/msig-mainnet.so").read_bytes()
        deployed = None
        fetched = 0
    else:
        elf, deployed = original_elf(pid)
        if pid == SERUM and sha(elf.rstrip(b"\0")) != ORIGINAL:
            raise ValueError(
                "Mainnet binary changed. Review and repin before adding new transactions."
            )
        new = head(pid, sigs[0] if sigs else None, maximum)
        # Refresh the most recent archived record even when there are no new transactions.
        batch = new + sigs[:1]
        for s in batch:
            records[s["signature"]] = fetch_record(s)
        fetched = len(batch)
        sigs = new + sigs
    if pid == SERUM and sha(elf.rstrip(b"\0")) != ORIGINAL:
        raise ValueError("Reference program does not match its pinned digest")
    if not sigs or len(records) != len(sigs):
        raise ValueError("Empty or incomplete history")
    if len({s["signature"] for s in sigs}) != len(sigs):
        raise ValueError("Duplicate signature")
    if not archive and pid != SERUM and sigs[-1]["slot"] < deployed:
        raise ValueError(
            "Multiple deployment versions require separate historical binaries. No comparison issued."
        )
    (root / "original.so").write_bytes(elf)
    write_json(root / "signatures.json", sigs)
    h = hashlib.sha256()
    with (root / "transactions.jsonl").open("wb") as out:
        for s in reversed(sigs):
            record = records[s["signature"]]
            if record["slot"] != s["slot"] or s.get("err") != record["err"]:
                raise ValueError("Conflicting history")
            raw = (
                json.dumps(record, separators=(",", ":"), sort_keys=True).encode()
                + b"\n"
            )
            h.update(raw)
            out.write(raw)
    return {
        "program": pid,
        "revision": PIN,
        "origin": "archive" if archive else "mainnet-beta",
        "firstSlot": sigs[-1]["slot"],
        "lastSlot": sigs[0]["slot"],
        "headSignature": sigs[0]["signature"],
        "signatures": len(sigs),
        "rpcTransactions": fetched,
        "deploymentSlot": deployed,
        "originalHash": sha(elf.rstrip(b"\0")),
        "historyHash": h.hexdigest(),
        "capturedAt": timestamp(),
    }


def summarize(r):
    wanted = [
        "transactions",
        "skipped_missing",
        "skipped_deployment",
        "earlier",
        "ab_match",
        "ab_known_gap",
        "lamports",
        "fidelity",
        "token_checked",
        "token_balances",
        "token_programs",
        "stubs",
    ]
    return {k: r[k] for k in wanted}


def consistent(r, count):
    n = r["transactions"]
    return (
        n > 0
        and n + r["skipped_deployment"] == count
        and r["skipped_missing"] == r["earlier"] == 0
        and r["ab_match"] == n
        and not r["ab_known_gap"]
        and not r["skeleton_paths"]
        and not r["divergences"]
        and not r["variant_divergences"]
    )


def compare(root, evidence, candidate, save_to=None):
    pid = evidence["program"]
    if (
        not candidate.startswith(b"\x7fELF")
        or sha(candidate.rstrip(b"\0")) == evidence["originalHash"]
    ):
        raise ValueError("A distinct compiled candidate ELF is required.")
    (root / "candidate.so").write_bytes(candidate)
    binary = ENGINE / "harness/target/debug/s2l-replay"
    args = [
        binary,
        "--program",
        pid,
        "--corpus",
        "transactions.jsonl",
        "--signatures",
        "signatures.json",
        "--a",
        "original.so",
        "--stub",
        ENGINE / "programs/elf/stub/noop.so",
    ]
    if pid == SERUM:
        args.extend(
            [
                "--external",
                ARCHIVE / "msig-external.json",
                "--names",
                "create_multisig,create_transaction,approve,set_owners_and_change_threshold,set_owners,change_threshold,execute_transaction",
            ]
        )
    evidence = dict(
        evidence, candidateHash=sha(candidate.rstrip(b"\0")), status="inconclusive"
    )
    for key, b in (("baseline", "original.so"), ("comparison", "candidate.so")):
        name = key + ".json"
        proc = run(
            args + ["--b", b, "--json", name], cwd=root, timeout=1800, allowed=(0, 1)
        )
        if not (root / name).is_file():
            raise ValueError("Replay produced no report")
        r = json.loads((root / name).read_bytes())
        if r["program"] != pid or r["elf_a"] != "original.so" or r["elf_b"] != b:
            raise ValueError("Runner returned an unrelated report")
        if save_to:
            write_json(save_to / name, r)
        evidence[key] = summarize(r)
        if key == "baseline" and (
            proc.returncode or not consistent(r, evidence["signatures"])
        ):
            evidence["reason"] = (
                "Baseline is incomplete or the original did not reproduce itself."
            )
            break
        if key == "comparison":
            if r["transactions"] != evidence["baseline"]["transactions"]:
                evidence["reason"] = "Candidate and baseline counts differ."
            elif proc.returncode or not consistent(r, evidence["signatures"]):
                evidence["status"] = "differences"
            elif any(
                x["stubs"]
                or x["transactions"] != x["fidelity"]
                or x["transactions"] != x["lamports"]
                or x["token_checked"] != x["token_balances"]
                for x in (r, evidence["baseline"])
            ):
                evidence["status"] = "limited"
                evidence["reason"] = (
                    "The two binaries agree locally. External calls or historical balances have incomplete coverage."
                )
            else:
                evidence["status"] = "matched"
    evidence["finishedAt"] = timestamp()
    return evidence


def replay(pid, candidate, *, archive=False, maximum=10000, save_to=None):
    with tempfile.TemporaryDirectory(prefix="s2l-replay-") as tmp:
        root = Path(tmp)
        evidence = capture(pid, root, archive=archive, maximum=maximum)
        return compare(root, evidence, candidate.read_bytes(), save_to)
