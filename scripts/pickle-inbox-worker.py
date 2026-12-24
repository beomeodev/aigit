#!/usr/bin/env python3
"""Pickle vault helper. Does not execute jobs or retry claims."""
import json
import os
import re
import stat
import sys
import urllib.parse
import urllib.request

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("claim", "reply"):
        raise ValueError("usage")
    config = os.path.expanduser("~/.crown-pickle-inbox.json")
    with os.fdopen(os.open(config, os.O_RDONLY | os.O_NOFOLLOW), "r") as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_mode & 0o077 or s.st_size > 4096:
            raise ValueError("unsafe_config")
        c = json.load(f)
    url = urllib.parse.urlsplit(c["url"])
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError("https_required")
    if not re.fullmatch(r"[a-f0-9]{64}", c["token"]):
        raise ValueError("invalid_token")
    action = sys.argv[1]
    body = {} if action == "claim" else json.loads(sys.stdin.read(24001))
    if action == "reply" and set(body) != {"id", "claim", "answer"}:
        raise ValueError("invalid_reply")
    req = urllib.request.Request(c["url"].rstrip("/") + "/" + action,
        data=json.dumps(body).encode(), method="POST",
        headers={"Authorization": "Bearer " + c["token"], "Content-Type": "application/json"})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=20) as r:
        raw = r.read(24001)
        if len(raw) > 24000:
            raise ValueError("response_too_large")
        print(json.dumps(json.loads(raw), ensure_ascii=False))

if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never leak credentials, URL, task text or HTTP response body into logs.
        print('{"error":"inbox_request_unconfirmed"}', file=sys.stderr)
        sys.exit(1)
