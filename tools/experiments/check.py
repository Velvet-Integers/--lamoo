"""Compare a fresh recording with the reviewed conformance results."""
import hashlib
import json
import sys
from pathlib import Path

def checked(path):
    data=json.loads(Path(path).read_bytes())
    files=data['files']
    assert len(files)==7 and len(data['report'].splitlines())==len(files)
    for key,text in files.items():
        claim=f"[evidence: sha256 {key} == {hashlib.sha256(text.encode()).hexdigest()}]"
        assert data["report"].count(claim)==1, key
    history=json.loads(files['history.json'])
    assert history["source"]=="recorded" and history["currentStateFallback"] is False
    assert history["verification"]["status"]=="PASS"
    return [history,json.loads(files["run.json"])["pins"]]+[
        [d[k] for k in ("case","config","baseline","candidate","steps","divergences","tolerated","verdict")]
        for d in (json.loads(files[f"case-{i}.json"]) for i in range(5))
    ]

if __name__=="__main__":
    if not __debug__ or checked(sys.argv[1])!=checked(Path(__file__).resolve().parents[2]/"public/experiments/latest.json"):
        sys.exit("Conformance results changed. Review the archived artifacts.")
    print("Five fresh comparisons, including recorded discrepancies, and Agave replay agree with baseline.")
