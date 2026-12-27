"""Install the pinned reference ports and compiler in a private working directory."""

import hashlib
import json
import os
import platform
import shutil
import subprocess
import tempfile
from pathlib import Path

from engine import ENGINE, LEAN, PIN, PORTS, SERUM, TARGETS, generate, write_json

SVM_PIN = "a49cc65f84682eca6c5ddaefc5c22a5a19a55b48"
ARCHIVES = [
    (
        f"https://codeload.github.com/Circular-fi/sol2lean/tar.gz/{PIN}",
        "4e0c88e3cb02a92636f0a73eb64f939c5f16ea0deceeb607e7dd80bc99c48a77",
    ),
    (
        f"https://codeload.github.com/aeyakovenko/lean-svm/tar.gz/{SVM_PIN}",
        "b5bebd8a73c4e1ec34b17dd364ffb90283a3fb98df4103d59baa87437061dda2",
    ),
    (
        f"https://github.com/leanprover/lean4/releases/download/v{LEAN}/lean-{LEAN}-linux.tar.zst",
        "2b7ab1ed8b92d2e6abfaf41344823b510064dbc9c0260cac73eb496ab2dea6eb",
    ),
]
CANDIDATE = ENGINE / "serum-lean.so"
MODEL = ENGINE / "serum.json"
INSTALL = ENGINE.parent / f"lean-{LEAN}"


def cmd(*args, cwd=None):
    subprocess.run(args, check=True, cwd=cwd)


def unpack(index, dest):
    url, expected = ARCHIVES[index]
    with tempfile.TemporaryDirectory(dir=ENGINE.parent) as tmp:
        path = Path(tmp) / "download"
        cmd(
            "curl",
            "-fLsS",
            "--proto",
            "=https",
            "--retry",
            "4",
            "--max-time",
            "900",
            url,
            "-o",
            path,
        )
        with path.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError(f"Digest mismatch for {url}")
        dest.mkdir(parents=True, exist_ok=True)
        cmd("tar", "--strip-components=1", "-xf", path, "-C", dest)


def setup():
    ENGINE.parent.mkdir(exist_ok=True, parents=True)
    if not shutil.which("lean"):
        if (platform.system(), platform.machine()) != ("Linux", "x86_64"):
            raise ValueError(f"Install Lean {LEAN} with Lake first.")
        with tempfile.TemporaryDirectory(dir=ENGINE.parent) as tmp:
            unpack(2, Path(tmp) / "lean")
            (Path(tmp) / "lean").rename(INSTALL)
        os.environ["PATH"] = str(INSTALL / "bin") + os.pathsep + os.environ["PATH"]
    if not ENGINE.exists():
        with tempfile.TemporaryDirectory(dir=ENGINE.parent) as tmp:
            src = Path(tmp) / "engine"
            unpack(0, src)
            svm = src / "vendor/lean-svm"
            unpack(1, svm)
            cmd(
                "patch",
                "-p1",
                "--forward",
                "--batch",
                "-i",
                "../patches/0001-sol2lean-extra-syscalls.patch",
                cwd=svm,
            )
            # The optional Circular snapshot backend is not used by the history runner.
            manifest = src / "harness/Cargo.toml"
            text = manifest.read_text().split("[profile.dev.package")[0]
            manifest.write_text(
                "".join(
                    line
                    for line in text.splitlines(True)
                    if not line.startswith(
                        ("circular = ", "circular-replay-api-usage = ")
                    )
                )
            )
            (src / ".lamoo-version").write_text(PIN + " " + SVM_PIN)
            src.rename(ENGINE)
    if (ENGINE / ".lamoo-version").read_text() != PIN + " " + SVM_PIN:
        raise ValueError("Choose an empty S2L_HOME to install the pinned versions.")
    os.environ.setdefault("CARGO_PROFILE_DEV_DEBUG", "0")
    os.environ.setdefault("CARGO_BUILD_JOBS", "4")
    cmd("cargo", "build", "--bin", "s2l-replay", cwd=ENGINE / "harness")
    prepare_reference()
    cmd(
        "lake",
        "build",
        "Sol2Lean",
        "Sol2Lean.Spec",
        "Gen.SerumMultisig.Program",
        "lean-svm:exe",
        cwd=PORTS,
    )
    cmd(
        "lake",
        "exe",
        "lean-svm",
        "build",
        "Gen.SerumMultisig.Program",
        "Gen.SerumMultisig.Program.entrypoint",
        "-o",
        CANDIDATE,
        cwd=PORTS,
    )


def prepare_reference():
    model = json.loads((ENGINE / "gen/models/serum-multisig.json").read_bytes())
    write_json(MODEL, dict(model, program_id=SERUM))
    with tempfile.TemporaryDirectory() as out:
        src = generate(MODEL, "SerumMultisig", out)
        for name in (*TARGETS, "Program"):
            generated = (src / (name + ".lean")).read_bytes()
            target = PORTS / "Gen/SerumMultisig" / (name + ".lean")
            if generated != target.read_bytes():
                if (
                    name != "Holes"
                    or b"".join(
                        line
                        for line in generated.splitlines(True)
                        if not line.startswith(
                            b"set_option linter.unusedVariables false "
                        )
                    )
                    != target.read_bytes()
                ):
                    raise ValueError("Reference drift in " + name + ".lean")
                target.write_bytes(generated)
