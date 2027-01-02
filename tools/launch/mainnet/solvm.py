"""Line-oriented adapter for one isolated, disposable LiteSVM ledger."""
import base64
import json
import pathlib
import sys

from solders.account import Account
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.transaction import VersionedTransaction
from solders.transaction_metadata import FailedTransactionMetadata

root = pathlib.Path(".native/launch/vm")
key = Pubkey.from_string
snapshot = json.loads((root / "accounts.json").read_text())
# The operator's key never enters this test. Simulate the deployment as unsigned,
# then enable normal signature checks for all creator and claimant operations.
svm = LiteSVM().with_sigverify(False)
for i, pub in enumerate(snapshot["programs"]):
    svm.add_program(key(pub), (root / f"{i}.so").read_bytes())
for pub, state in snapshot["accounts"].items():
    svm.set_account(key(pub), Account(
        int(state["lamports"]), base64.b64decode(state["data"][0]), key(state["owner"]),
        state["executable"],
    ))


def account(pub):
    a = svm.get_account(key(pub))
    if a is None:
        return None
    data = [base64.b64encode(a.data).decode(), "base64"]
    return dict(owner=str(a.owner), data=data, executable=a.executable,
                lamports=str(a.lamports), rentEpoch=1, space=len(a.data))


def apply(command):
    if "verify" in command:
        svm.with_sigverify(True)
        return True
    if "fund" in command:
        svm.airdrop(key(command["fund"]), 2000 * 10**9)
        return str(svm.latest_blockhash())
    if "tick" in command:
        clock = svm.get_clock()
        clock.unix_timestamp += command["tick"]
        svm.set_clock(clock)
        svm.expire_blockhash()
        svm.warp_to_slot(svm.get_clock().slot + 1)
        return str(svm.latest_blockhash())
    if "get" in command:
        return [account(pub) for pub in command["get"]]
    if "rent" in command:
        return svm.minimum_balance_for_rent_exemption(command["rent"])
    if "tx" in command:
        transaction = VersionedTransaction.from_bytes(base64.b64decode(command["tx"]))
        result = svm.send_transaction(transaction)
        if isinstance(result, FailedTransactionMetadata):
            return dict(error=str(result.err()), logs=result.meta().logs()[-15:])
        return dict(cu=result.compute_units_consumed())
    raise ValueError("Unknown command")


for line in sys.stdin:
    try:
        print(json.dumps(apply(json.loads(line))), flush=True)
    except Exception as exc:
        print(json.dumps(dict(error=str(exc))), flush=True)
