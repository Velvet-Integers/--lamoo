"""Bridge to a separate Cue server. Only creates drafts or reads aggregate reports."""
import argparse
import getpass
import json
import os
import re
import sys
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, HTTPCookieProcessor, Request, build_opener


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("Use the direct URL of the Cue server")


def origin(value):
    url = urlsplit(value)
    if (not url.hostname or url.username or url.password or url.path not in ("", "/")
            or url.fragment or url.query or not (url.scheme == "https" or (
            url.scheme == "http" and url.hostname in ("127.0.0.1", "::1", "localhost")))):
        raise ValueError("Use HTTPS or an HTTP loopback origin for CUE_URL")
    return value.rstrip("/")


def ident(value):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", value):
        raise ValueError("Invalid Cue ID")
    return value


class Cue:
    def __init__(self, server):
        self.url = origin(server)
        self.session = build_opener(Direct(), HTTPCookieProcessor(CookieJar()))

    def call(self, method, path, body=None):
        request = Request(self.url + "/api/" + path,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Origin": self.url}, method=method)
        with self.session.open(request, timeout=30) as res:
            return json.loads(res.read(8_000_000))

    def draft(self, data, urls):
        task, variants = data["task"].strip(), data["variants"]
        if (data["format"] != "lamoo.cue.v1" or not 1 <= len(task) <= 1000
                or not 2 <= len(variants) <= 3 or len(urls) not in (0, len(variants))):
            raise ValueError("Use a studio export and either zero URLs or one per interface.")
        for i, item in enumerate(variants):
            if item["variant"] != "ABC"[i] or not isinstance(item["title"], str):
                raise ValueError("Unexpected variant")
        for url in urls:
            u = urlsplit(url)
            if u.scheme != "https" or not u.hostname or u.username or u.password:
                raise ValueError("Use accessible HTTPS destinations")
        test = self.call("POST", "tests", {"title": ("??? · " + task)[:150]})["test"]
        path = "tests/" + ident(test["id"])
        print("Draft ID:", test["id"], flush=True)
        self.call("PATCH", path, {
            "consentText": "With your consent, this study records responses, task times and interaction events on the test page. Screen and microphone recording are disabled. You may stop at any time.",
            "settings": {k: False for k in ("recordScreen", "recordMic", "requireRecording", "collectDeviceInfo")}})
        for i, item in enumerate(variants):
            title = item["variant"] + " · " + item["title"][:90]
            step = test["steps"][0] if i == 0 else self.call("POST", path + "/steps",
                {"kind": "task", "position": i, "title": title})["step"]
            self.call("PATCH", path + "/steps/" + ident(step["id"]), {
                "title": title, "description": task, "url": urls[i] if urls else None})
        saved = self.call("GET", path)["test"]
        if (saved["status"] != "draft" or any(saved["settings"][key] for key in
                ("recordScreen","recordMic","requireRecording","collectDeviceInfo"))
                or [s["description"] for s in saved["steps"] if s["kind"] == "task"] != [task]*len(variants)):
            raise ValueError("Review the saved draft in Cue")
        print("Draft checked. Review the destination links and consent text in Cue before sharing.")

    def report(self, test):
        report = self.call("GET", "tests/" + ident(test) + "/report")["report"]
        return {"report": {
            "totals": {k: report["totals"][k] for k in ("participants", "completed")},
            "steps": [{k: s[k] for k in ("title","attempts","completed","medianDurationMs","friction")}
                      for s in report["steps"] if s["kind"] == "task"]}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["create", "export"])
    parser.add_argument("source", help="Study JSON filename to create, or test ID to export")
    parser.add_argument("--url", action="append", default=[], help="Optional HTTPS target, once per variant")
    parser.add_argument("--out", type=Path, default=Path("cue-report.json"))
    args = parser.parse_args()
    cue = Cue(os.environ["CUE_URL"])
    cue.call("POST", "auth/login", {"email": os.environ["CUE_EMAIL"],
        "password": os.environ.get("CUE_PASSWORD") or getpass.getpass("Cue password: ")})
    if args.action == "create":
        cue.draft(json.loads(Path(args.source).read_text()), args.url)
    else:
        with args.out.open("x") as f:
            json.dump(cue.report(args.source), f, indent=2)
        print("Aggregate report saved to", args.out)


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, TypeError, OSError, AttributeError) as error:
        sys.exit("Cue request stopped: " + str(error))
