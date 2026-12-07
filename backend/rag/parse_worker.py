"""Disposable parser process: CPU/time bounded, no tools or network code."""

import json
import resource
import sys
from pathlib import Path
from .ingestion import extract

if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
    try:
        path = Path(sys.argv[1])
        print(json.dumps({"pages": extract(path.read_bytes(), path.suffix.lower())}))
    except Exception as exc:
        print(
            json.dumps(
                {
                    "error": str(exc)[:240]
                    if isinstance(exc, ValueError)
                    else "Document parsing failed. The file may be damaged or unsupported."
                }
            )
        )
        sys.exit(1)
