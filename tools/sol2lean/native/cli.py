"""Local-only native runner. See tools/sol2lean/README.md."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

from bootstrap import CANDIDATE, MODEL, setup
from engine import PIN, ROOT, SERUM, SURVEY, verify_model, write_json
from replay import replay


def check(model, module):
    r = verify_model(model, module)
    print(
        f"{module} | Lean {r['lean']} | {r['checked']}/{r['fields']} field theorems",
        flush=True,
    )
    return r


def execute(args, progress=print):
    reference = args.command == "reference" or (
        args.command == "serve" and not args.model
    )
    result = {"format": "lamoo.native.v1", "revision": PIN}
    if reference or args.command in ("verify", "serve"):
        progress("Checking field theorems and axiom dependencies")
        result["proof"] = check(args.model or SURVEY, args.module or "SurveyDesk")
        if reference:
            progress("Checking the generated Serum Multisig validators")
            result["serum"] = check(MODEL, "SerumMultisig")
    if reference or args.command == "replay" or args.candidate:
        pid = SERUM if reference else args.program or result["proof"]["program"]
        progress("Replaying the original and the compiled port in local SVMs")
        result["replay"] = replay(
            pid,
            args.candidate or CANDIDATE,
            archive=args.archive,
            maximum=args.maximum,
            save_to=args.out.parent / "reports",
        )
    write_json(args.out, result)
    return result


def successful(result):
    for k in ("proof", "serum"):
        if k in result and result[k]["status"] != "checked":
            return False
    return not (
        "replay" in result and result["replay"]["status"] not in ("matched", "limited")
    )


def show(result):
    lines = ["## Native checks"]
    for key in ("proof", "serum"):
        if key in result:
            p = result[key]
            lines.append(
                f"- {p['module']} • Lean {p['lean']} • {p['checked']}/{p['fields']} fields checked, {p['holes']} holes"
            )
    if "replay" in result:
        r = result["replay"]
        lines.append(
            f"- {r['origin']} • through slot {r['lastSlot']} • {r['signatures']} signatures • {r['status']}"
        )
        for k in ("baseline", "comparison"):
            if k in r:
                v = r[k]
                lines.append(
                    f"- {k} • {v['ab_match']}/{v['transactions']} local matches • {v['fidelity']} outcomes and {v['lamports']} balance changes match history • {len(v['stubs'])} stubs"
                )
        if "reason" in r:
            lines.append(r["reason"])
    output = "\n".join(lines) + "\n"
    print(output)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", choices=["setup", "verify", "reference", "replay", "serve"]
    )
    parser.add_argument(
        "--out", type=Path, default=ROOT / ".native/results/native.json"
    )
    parser.add_argument("--model", type=Path)
    parser.add_argument("--module")
    parser.add_argument("--program")
    parser.add_argument("--candidate", type=Path)
    parser.add_argument(
        "--maximum", type=int, default=10000, help="Maximum new signatures to read"
    )
    parser.add_argument(
        "--archive", action="store_true", help="Explicitly use the offline Serum corpus"
    )
    args = parser.parse_args()
    if args.command == "setup":
        setup()
        return
    if not 1 <= args.maximum <= 100000:
        parser.error("Set --maximum between 1 and 100000.")
    if bool(args.model) != bool(args.module) or (
        args.model and args.command not in ("serve", "verify")
    ):
        parser.error("Use --model and --module together with verify or serve.")
    if args.command == "replay":
        if args.model or bool(args.candidate) != bool(args.program):
            parser.error(
                "Supply both --program and --candidate or use the Serum reference."
            )
        args.program = args.program or SERUM
    elif args.program or (
        args.candidate and not (args.command == "serve" and args.model)
    ):
        parser.error(
            "Use replay --program ID --candidate FILE, or serve --model FILE --module NAME --candidate FILE."
        )
    if args.command == "serve":
        from bridge import serve

        serve(lambda progress: execute(args, progress))
        return
    result = execute(args)
    show(result)
    print("Receipt:", args.out)
    if not successful(result):
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        ValueError,
        KeyError,
        RuntimeError,
        subprocess.SubprocessError,
    ) as exc:
        sys.exit("Native run stopped: " + str(exc))
