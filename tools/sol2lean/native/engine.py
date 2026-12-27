"""Native checks for trusted, local Anchor ports. Never evaluate uploads as Lean."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
ENGINE = Path(os.environ.get("S2L_HOME", ROOT / ".native/sol2lean")).resolve()
PORTS = ENGINE / "ports"
PIN = "a8edd3a64bc4b73963ef1c869d50863b67b4dc82"
LEAN = "4.36.0"
SURVEY = ROOT / "public/sol2lean/survey-desk.json"
SERUM = "msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt"
TARGETS = ("Types", "Holes", "Validate", "Proofs")


def sha(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def timestamp():
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as f:
        json.dump(obj, f, indent=2, sort_keys=True)
        f.write("\n")
    os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def run(args, *, cwd=ROOT, env=None, timeout=300, allowed=(0,)):
    proc = subprocess.run(
        args,
        check=False,
        cwd=cwd,
        env=env,
        text=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        timeout=timeout,
    )
    if proc.returncode not in allowed:
        raise ValueError(
            f"{Path(args[0]).name} exited {proc.returncode}: {proc.stdout[-1800:]}"
        )
    return proc


def generate(model, module, output):
    if not re.fullmatch(r"[A-Z][a-zA-Z0-9]{0,47}", module):
        raise ValueError("Use a short capitalised module name.")
    if Path(model).stat().st_size > 1_500_000:
        raise ValueError("Model exceeds 1.5 MB.")
    args = [
        sys.executable,
        "-I",
        ROOT / "tools/sol2lean/tools/s2l_gen.py",
        Path(model).resolve(),
        module,
        "--out",
        Path(output).resolve(),
    ]
    run(args, timeout=60)
    return Path(output) / module


def verify_sources(path: Path):
    """Check the proof dependency graph from scratch, never reusing user .olean files."""
    module = path.name
    if not re.fullmatch(r"[A-Z][a-zA-Z0-9]{0,47}", module):
        raise ValueError("Invalid module name")
    version = run(["lean", "--version"], cwd=PORTS).stdout
    if not re.search(r"version " + re.escape(LEAN) + r"[, )]", version):
        raise ValueError(f"Expected Lean {LEAN}, got {version.strip()}")
    data = {f: (path / (f + ".lean")).read_bytes() for f in TARGETS}
    report = json.loads((path / "Report.json").read_bytes())
    stats = report["proofs"]
    names = re.findall(
        r"^theorem ([a-zA-Z_][a-zA-Z_0-9]*)\b", data["Proofs"].decode(), re.MULTILINE
    )
    if (
        len(set(names)) != len(names)
        or len(names) != stats["fields_with_theorem"]
        or len(names) > stats["fields"]
    ):
        raise ValueError("The generated proof inventory differs from Report.json.")
    hashes = {f + ".lean": sha(data[f]) for f in TARGETS}
    result = {
        "module": module,
        "lean": LEAN,
        "fields": stats["fields"],
        "hashes": hashes,
        "uncovered": [x["function"] for x in stats["not_covered"]],
        "holes": len(report["holes"]),
        "checked": 0,
        "theorems": [],
        "status": "no_theorems",
    }
    if not names:
        return result
    with tempfile.TemporaryDirectory(prefix="lean-audit-") as d:
        root = Path(d)
        dest = root / "Gen" / module
        dest.mkdir(parents=True)
        lib = ".lake/build/lib/lean"
        env = {
            **os.environ,
            "LEAN_PATH": os.pathsep.join(
                map(str, [root, PORTS / lib, ENGINE / "vendor/lean-svm" / lib])
            ),
        }
        for stem in TARGETS:
            file = dest / (stem + ".lean")
            file.write_bytes(data[stem])
            text = run(
                [
                    "lean",
                    "-j2",
                    "-o",
                    file.with_suffix(".olean").relative_to(root),
                    file.relative_to(root),
                ],
                cwd=root,
                env=env,
                timeout=180,
            ).stdout
            if re.search(r"declaration uses .?sorry|sorryAx", text):
                raise ValueError("Lean reported an admitted proof.")
        refs = ["Gen." + module + "." + n for n in names]
        (root / "Audit.lean").write_text(
            "import Gen."
            + module
            + ".Proofs\n"
            + "".join("#print axioms " + n + "\n" for n in refs)
        )
        output = run(
            ["lean", "-j2", "Audit.lean"], cwd=root, env=env, timeout=120
        ).stdout
        verified = []
        for name in refs:
            row = re.search(
                r"'"
                + re.escape(name)
                + r"' (?:does not depend on any axioms|depends on axioms: \[([^\]]*)\])",
                output,
            )
            if not row:
                raise ValueError("No axiom inventory for " + name + " " + output[:320])
            deps = sorted(
                filter(None, (a.strip() for a in (row.group(1) or "").split(",")))
            )
            if set(deps) - {"propext", "Classical.choice", "Quot.sound"}:
                raise ValueError("Unexpected proof dependency: " + ", ".join(deps))
            verified.append({"name": name, "axioms": deps})
        result.update(status="checked", theorems=verified, checked=len(verified))
    return result


def verify_model(model, module):
    with tempfile.TemporaryDirectory(prefix="port-source-") as tmp:
        result = verify_sources(generate(model, module, tmp))
        result.update(
            modelHash=sha(model.read_bytes()),
            program=json.loads(model.read_bytes())["program_id"],
            checkedAt=timestamp(),
            revision=PIN,
        )
        return result


bin_path = ENGINE.parent / f"lean-{LEAN}/bin"
if (bin_path / "lean").is_file():
    os.environ["PATH"] = str(bin_path) + os.pathsep + os.environ["PATH"]
