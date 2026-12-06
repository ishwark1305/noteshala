"""Smoke-test the deployed API using a Supabase access token."""

import argparse
import json
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def _get(base_url: str, path: str, token: str | None = None) -> bytes:
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = Request(f"{base_url.rstrip('/')}{path}", headers=headers)
    with urlopen(request, timeout=20) as response:
        if response.status != 200:
            raise RuntimeError(f"{path} returned HTTP {response.status}")
        return response.read()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base-url",
        default=os.environ.get("NOTESHALA_API_URL"),
        help="Deployed API base URL (or set NOTESHALA_API_URL)",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("NOTESHALA_TEST_TOKEN"),
        help="Supabase access token (or set NOTESHALA_TEST_TOKEN)",
    )
    args = parser.parse_args()
    if not args.base_url:
        parser.error("Provide --base-url or set NOTESHALA_API_URL")
    if not args.token:
        parser.error("Provide --token or set NOTESHALA_TEST_TOKEN")

    checks = [
        ("/health", False),
        ("/me", True),
        ("/subjects", True),
        ("/sources", True),
        ("/progress/weak-topics", True),
    ]
    for path, authenticated in checks:
        try:
            body = _get(args.base_url, path, args.token if authenticated else None)
            if path == "/health":
                health = json.loads(body)
                if health.get("status") != "ok":
                    raise RuntimeError("/health did not return status=ok")
        except HTTPError as error:
            print(f"FAIL {path}: HTTP {error.code}", file=sys.stderr)
            return 1
        except (URLError, TimeoutError, ValueError, RuntimeError) as error:
            print(
                f"FAIL {path}: {type(error).__name__}",
                file=sys.stderr,
            )
            return 1
        print(f"PASS {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
