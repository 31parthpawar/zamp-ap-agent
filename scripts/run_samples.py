"""Run sample invoices through the live API and compare with samples/manifest.json.

Usage:
  python scripts/run_samples.py                       # all 10 samples on http://localhost:3000
  python scripts/run_samples.py 01 05 --verbose       # only samples starting with 01 / 05, print stage messages
  python scripts/run_samples.py --base https://your-app.vercel.app --repeat 5

Each pass: Reset demo -> upload sample -> POST /api/queue/tick until it is processed -> read the result.
No third-party dependencies (urllib only).
"""
import argparse
import json
import os
import sys
import time
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLES = os.path.join(ROOT, "samples")


def call(base, method, path, body=None, headers=None, timeout=180):
    req = urllib.request.Request(base + path, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path} -> {e.code}: {e.read().decode('utf-8', 'replace')}")


def upload(base, path):
    boundary = uuid.uuid4().hex
    name = os.path.basename(path)
    with open(path, "rb") as f:
        data = f.read()
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{name}\"\r\n"
        f"Content-Type: application/pdf\r\n\r\n"
    ).encode() + data + f"\r\n--{boundary}--\r\n".encode()
    return call(base, "POST", "/api/upload", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})["ids"][0]


def run_pass(base, entries, verbose):
    call(base, "POST", "/api/reset")
    call(base, "POST", "/api/queue", json.dumps({"action": "resume"}).encode(), {"Content-Type": "application/json"})
    results = []
    for e in entries:
        inv_id = upload(base, os.path.join(SAMPLES, e["file"]))
        # Tick until this invoice is final. An open browser tab may claim it first
        # (claim_next_invoice serialises claims), so wait on the status, not on our own tick.
        deadline = time.time() + 240
        while time.time() < deadline:
            if call(base, "POST", "/api/queue/tick").get("processed") == inv_id:
                break
            if call(base, "GET", f"/api/invoices/{inv_id}")["invoice"]["status"] not in ("Queued", "Processing"):
                break
            time.sleep(1)
        inv = call(base, "GET", f"/api/invoices/{inv_id}")["invoice"]
        ok = inv["status"] == e["expected_status"] and inv.get("review_list") == e.get("expected_review_list")
        codes = ",".join(f"{r['severity'][0]}:{r['code']}" for r in inv["reason_codes"]) or "-"
        print(f"{'PASS' if ok else 'FAIL'}  {e['file']:<26} {inv['status']:<26} {str(inv.get('review_list') or ''):<9} score={inv.get('score')}  {codes}")
        if not ok:
            print(f"      expected: {e['expected_status']} / {e.get('expected_review_list')}   error: {inv.get('error')}")
        if verbose or not ok:
            for s in inv["stages"]:
                print(f"      [{s['status']:>7}] {s['label']}")
                for m in s["messages"]:
                    print(f"                {m['level']:<5} {m['text']}")
            print(f"      explanation: {inv.get('explanation')}")
            print(f"      next action: {inv.get('next_action')}")
            if inv.get("vendor_email_draft"):
                print(f"      email: {inv['vendor_email_draft']['subject']} -> {inv['vendor_email_draft']['to_email']}")
        results.append((e["file"], inv["status"], inv.get("review_list"), inv.get("score"), codes, inv.get("approved_amount"), inv.get("held_amount")))
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("only", nargs="*", help="sample file prefixes, e.g. 01 05")
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--repeat", type=int, default=1)
    ap.add_argument("--verbose", action="store_true")
    a = ap.parse_args()
    with open(os.path.join(SAMPLES, "manifest.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    entries = [e for e in manifest if not a.only or any(e["file"].startswith(p) for p in a.only)]
    passes = []
    for i in range(a.repeat):
        print(f"\n=== Pass {i + 1}/{a.repeat} ({a.base}) ===")
        passes.append(run_pass(a.base, entries, a.verbose))
    if a.repeat > 1:
        same = all(p == passes[0] for p in passes)
        print(f"\nIdentical results across {a.repeat} passes: {'YES' if same else 'NO'}")
        sys.exit(0 if same else 1)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
