#!/usr/bin/env python3
"""Pickle vault helper. Does not execute jobs or retry claims."""
import json
import os
import re
import stat
import sys
import urllib.parse
import urllib.request

TOKEN_NAME = "CROWN_PICKLE_INBOX_TOKEN"
URL_NAME = "CROWN_PICKLE_INBOX_URL"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def settings():
    # Native named Vault secret, never copied to a file. Explicit environment
    # mode fails closed if check.sh does not receive the named secret.
    if URL_NAME in os.environ or TOKEN_NAME in os.environ:
        return {"url": os.environ[URL_NAME], "token": os.environ[TOKEN_NAME]}
    config = os.path.expanduser("~/.crown-pickle-inbox.json")
    with os.fdopen(os.open(config, os.O_RDONLY | os.O_NOFOLLOW), "r") as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_mode & 0o077 or s.st_size > 4096:
            raise ValueError("unsafe_config")
        return json.load(f)

def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("check", "peek", "claim", "reply"):
        raise ValueError("usage")
    c = settings()
    url = urllib.parse.urlsplit(c["url"])
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError("https_required")
    if not re.fullmatch(r"[a-f0-9]{64}", c["token"]):
        raise ValueError("invalid_token")
    mode = sys.argv[1]
    action = "peek" if mode == "check" else mode
    body = {} if action in ("peek", "claim") else json.loads(sys.stdin.read(24001))
    if action == "reply" and set(body) != {"id", "claim", "answer"}:
        raise ValueError("invalid_reply")
    req = urllib.request.Request(c["url"].rstrip("/") + "/" + action,
        data=json.dumps(body).encode(), method="POST",
        headers={"Authorization": "Bearer " + c["token"], "Content-Type": "application/json"})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=20) as r:
        raw = r.read(24001)
        if len(raw) > 24000:
            raise ValueError("response_too_large")
        result = json.loads(raw)
        if action == "peek":
            if set(result) != {"available", "blocked"} or any(type(result[k]) is not bool for k in result) or (result["available"] and result["blocked"]):
                raise ValueError("invalid_peek")
            if mode == "check":
                return 0 if result["available"] else 1
        print(json.dumps(result, ensure_ascii=False))
        return 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        # Never leak credentials, URL, task text or HTTP response body into logs.
        print('{"error":"inbox_request_unconfirmed"}', file=sys.stderr)
        sys.exit(2)
