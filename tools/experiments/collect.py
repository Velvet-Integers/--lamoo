"""Build an inspectable result from actual executions. Never send or sign a transaction."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from setup import HOME, LEAN_CLIENT, ROOT, SOURCES, digest, install

sys.path.insert(0,str(ROOT/"tools/sol2lean/native"))
from engine import write_json

CASES=("counter","vault","noop","amm","lending")
SIG=re.compile(r"[1-9A-HJ-NP-Za-km-z]{64,88}")


def run(cmd,cwd,allowed=(0,),env=None):
    p=subprocess.run(cmd,cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=480,check=False)
    if p.returncode not in allowed:
        raise ValueError(f"{Path(cmd[0]).name} stopped with exit {p.returncode}. No result recorded.")
    return p


def compare(out,custom=None):
    src=HOME/"solean"
    if digest(HOME/"leansol")!=LEAN_CLIENT:
        raise ValueError("Unexpected Lean client executable")
    results=[]
    for name in CASES if custom is None else ("local",):
        test=custom.resolve() if custom else src/f"cases/qedsvm/lean-{name}.toml"
        report=out/(name+".json")
        proc=run([src/"target/debug/solean","run","--case",test,"--baseline","litesvm",
             "--candidate","cmd:python3","--candidate-name","leanclient","--candidate-arg","adapters/leanclient/solean_leansol.py","--report",report],
             src,(0,1),env={**os.environ,"LEANSOL_BIN":str(HOME/"leansol")})
        r=json.loads(report.read_bytes())
        v=r["verdict"]
        if (r["baseline"]["name"]!="litesvm" or r["candidate"]["name"]!="leanclient" or
             not r["steps"]["executed"] or r["steps"]["executed"]!=r["steps"]["compared"] or
             v["divergence_count"]!=len(r["divergences"]) or v["passed"]!= (not r["divergences"]) or
             (proc.returncode==0)!=v["passed"] or r["config"]!={"cu_tolerance":2 if not custom and name in ("amm","lending") else 0,"ignore_cu":False,"ignore_logs":False}):
            raise ValueError("Incomplete or inconsistent observations for "+name)
        results.append(r)
    return results


def replay(out,signature):
    if signature and not SIG.fullmatch(signature):
        raise ValueError("Supply a base58 transaction signature")
    cmd=[HOME/"bin/svm-replay"]
    if signature:
        cmd+=["tx",signature,"--json"]
    else:
        cmd+=["demo","--json"]
    p=run(cmd,out,tuple(range(126)))
    data=json.loads(p.stdout)
    if data.get("error") or p.returncode:
        raise ValueError("Historical replay unavailable ("+str(data.get("error",{}).get("code","no receipt"))+"). No current-state substitution.")
    receipt=data.get("receipt",data)
    v=receipt["verification"]
    if (receipt["currentStateFallback"] is not False or v["status"]!="PASS" or
        receipt["outcome"]!="COMPLETED" or v["accountOverride"]["attempted"]):
        raise ValueError("Unverified replay")
    if not signature:
        raw=HOME/"svm/demo/request.json"
        if not data["matched"] or digest(raw)!=receipt["requestIdentity"]:
            raise ValueError("Archived evidence mismatch")
        target=json.loads(raw.read_bytes())["fixture"]["target"]
        slot=target["targetSlot"]
        sig=target["signature"]
    else:
        sig=signature
        original=data.get("result",{}).get("original",{})
        slot=original.get("slot") or original.get("targetSlot") or receipt.get("targetSlot")
        if original.get("signature",sig)!=sig:
            raise ValueError("Wrong transaction")
    return dict(signature=sig,slot=slot,source="txlab" if signature else "recorded",
            scope=receipt["scope"],agave=receipt["runtime"]["agave"],verification=v,
            evidence=receipt["requestIdentity"],currentStateFallback=False)


def pack(results,history,out):
    files={}
    for i,row in enumerate(results):
        files[f"case-{i}.json"]=json.dumps(row,sort_keys=True,indent=2)+"\n"
    if history:
        files["history.json"]=json.dumps(history,sort_keys=True,indent=2)+"\n"
    files["run.json"]=json.dumps(dict(checked=datetime.now(timezone.utc).isoformat(timespec="seconds"),pins={k:v[1] for k,v in SOURCES.items()}),sort_keys=True)+"\n"
    report=""
    for name,body in files.items():
        (out/name).write_text(body)
        h=hashlib.sha256(body.encode()).hexdigest()
        report+=f"- CLAIM: {name} matches the captured bytes [evidence: sha256 {name} == {h}]\n"
    path=out/"report.md"
    path.write_text(report)
    run([HOME/"paperproof/target/debug/paperproof","verify",path,"--bundle",out],out)
    return {"format":"lamoo.experiments.v1","files":files,"report":report}


def execute(args,progress=print):
    with tempfile.TemporaryDirectory() as d:
        tmp=Path(d)
        progress("Comparing Lean Client and LiteSVM")
        cases=compare(tmp,args.case)
        progress("Replaying a signed historical transaction")
        history=replay(tmp,args.signature)
        progress("Checking every report with Paperproof")
        data=pack(cases,history,tmp)
        write_json(args.out,data)
        counts={r["case"]["name"]:r["verdict"]["divergence_count"] for r in cases}
        print("Differences:",counts,"History:",history["signature"],"Paperproof: pass",flush=True)
        if args.strict and any(counts.values()):
            raise ValueError("Differences recorded. See the written reports.")
        return data


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=["setup","run","serve"])
    parser.add_argument("--signature",help="Read a specific transaction from TxLab")
    parser.add_argument("--case",type=Path,help="Trusted local solean TOML case with a compiled program")
    parser.add_argument("--out",type=Path,default=ROOT/".native/results/experiments.json")
    parser.add_argument("--strict",action="store_true",help="Exit nonzero for measured differences")
    args=parser.parse_args()
    if args.action=="setup":
        install()
    elif args.action=="serve":
        from bridge import serve
        serve(lambda progress:execute(args,progress))
    else:
        execute(args)


if __name__=="__main__":
    try:
        main()
    except (OSError,KeyError,ValueError,subprocess.SubprocessError) as error:
        sys.exit("Stopped: "+str(error))
