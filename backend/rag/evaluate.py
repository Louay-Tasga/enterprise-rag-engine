"""Retrieval evaluation against the checked-in supporting-document manifest."""

import json
import time
from .config import ROOT
from .security import Identity
from .retrieval import retrieve


def run():
    identity = Identity("demo", "viewer", "evaluation", "evaluation", True, "", "")
    cases = json.loads((ROOT / "demo/evaluation.json").read_text())
    report = {}
    for mode in ["semantic", "keyword", "hybrid"]:
        results = []
        for case in cases:
            t = time.perf_counter()
            sources = retrieve(identity, case["question"], mode=mode)
            found = {s["identifier"] for s in sources}
            expected = set(case["expected_identifiers"])
            results.append(
                {
                    **case,
                    "retrieved": sorted(found),
                    "hit": bool(found & expected),
                    "recall": len(found & expected) / len(expected),
                    "latency_ms": round((time.perf_counter() - t) * 1000, 1),
                }
            )
        report[mode] = {
            "hit_rate_at_6": sum(r["hit"] for r in results) / len(results),
            "mean_support_recall_at_6": sum(r["recall"] for r in results) / len(results),
            "cases": results,
        }
        print(mode, report[mode]["hit_rate_at_6"], report[mode]["mean_support_recall_at_6"], flush=True)
    (ROOT / "docs/retrieval-evaluation.json").write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    run()
