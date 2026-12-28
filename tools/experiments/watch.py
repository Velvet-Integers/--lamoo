"""Resolve one finalized signature for scheduled mainnet checks without logging the RPC URL."""

import json
import os
import re
import sys
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def latest():
    address = os.environ["LAB_PROGRAM_ID"]
    if not re.fullmatch("[1-9A-HJ-NP-Za-km-z]{32,44}", address):
        raise ValueError
    url = "https://mainnet.helius-rpc.com/?" + urllib.parse.urlencode(
        {"api-key": os.environ["HELIUS_API_KEY"]}
    )
    body = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getTransactionsForAddress",
        "params": [
            address,
            {"transactionDetails": "signatures", "limit": 1, "sortOrder": "desc",
             "commitment": "finalized", "filters": {"status": "succeeded"}},
        ],
    }
    request = urllib.request.Request(
        url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}
    )
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as r:
        sig = json.loads(r.read(65536))["result"]["data"][0]["signature"]
    if not re.fullmatch("[1-9A-HJ-NP-Za-km-z]{64,88}", sig):
        raise ValueError
    return sig


if __name__ == "__main__":
    try:
        print(latest())
    except Exception:
        sys.exit("No verified Helius signature returned. Check program, account and quota.")
