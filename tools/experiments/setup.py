"""Install the three native CLIs on Linux x86-64. All downloads are pinned."""
import hashlib
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOME = Path(os.environ.get("LAB_TOOLS", ROOT / ".native/experiments")).resolve()
SOURCES = {
    "solean": ("AkashJana18/solean", "2a3f56aff35c7c7c042bff91d5c78a991a33a005", "2933a5458e1f16c893e3a910cdfaf03e7f11f86e9021b94dbe028c4e195e29ee"),
    "paperproof": ("david-engelmann/paperproof", "431154eed394185640b707244e603cfbf8845f12", "5c86724f7041354b5e2492d4b2b02dd12dcf21a6d4d1f6b129297db86bb56e71"),
    "svm-replay": ("xternet/svm-replay","fad3916ff7b6dd795c4a7743a4b5984a7c2d01d0","a65aa45d1a07faf7beee4db1fdff17e68480b8f37228ab88e947fae90cf1549e"),
}
LEAN_CLIENT="e7555412c5e9b8c78414be79181c7f0e8fa2eae8c0ed3bab5125e8b43631d157"
SVM_RELEASE="7d2d72bc8595f9154c52831fe3556f97ce6a5376ea4f2483847a323789a20007"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()


def download(url, path, sha):
    subprocess.run(["curl","--proto","=https","--retry","3","-fsSL","--max-time","600",url,"-o",path],check=True)
    if digest(path)!=sha:
        raise ValueError("Runtime checksum mismatch: "+path.name)


def install():
    HOME.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory(dir=HOME) as t:
        tmp=Path(t)
        for name,(repo,commit,sha) in SOURCES.items():
            dest=HOME/name
            if not dest.exists():
                archive=tmp/(name+".tgz")
                download(f"https://codeload.github.com/{repo}/tar.gz/{commit}",archive,sha)
                out=tmp/name
                out.mkdir()
                subprocess.run(["tar","-xzf",archive,"--strip-components=1","-C",out],check=True)
                (out/".pin").write_text(commit)
                out.rename(dest)
            if (dest/".pin").read_text()!=commit:
                raise ValueError("Select an empty LAB_TOOLS directory for updated pins.")
        if not (HOME/"leansol").is_file():
            download("https://github.com/MidTermDev/lean-Solana-client/releases/download/v0.19.0/leansol-x86_64-linux",tmp/"leansol",LEAN_CLIENT)
            (tmp/"leansol").chmod(0o755)
            (tmp/"leansol").rename(HOME/"leansol")
        if not (HOME/"bin/svm-replay").is_file():
            archive=tmp/"svm.tgz"
            download("https://github.com/xternet/svm-replay/releases/download/v0.3.1/svm-replay-0.3.1-linux-x86_64.tar.gz",archive,SVM_RELEASE)
            subprocess.run(["sh",HOME/"svm-replay/install.sh","--prefix",HOME/"svm","--bin-dir",HOME/"bin","--archive",archive,"--sha256",SVM_RELEASE],check=True)
        os.environ.setdefault("CARGO_PROFILE_DEV_DEBUG","0")
        for name in ("solean","paperproof"):
            subprocess.run(["cargo","+stable","build","--locked"],cwd=HOME/name,check=True)


if __name__=="__main__":
    install()
