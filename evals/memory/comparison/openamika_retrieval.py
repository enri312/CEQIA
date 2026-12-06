"""Use OpenAmika's CandidateF without vectors or event packets."""
import json
import sys
from datetime import datetime
from pathlib import Path


def main():
    brain = Path(sys.argv[1]).resolve() / "brain"
    sys.path.insert(0, str(brain))
    from f_method import CandidateF

    corpus = json.load(sys.stdin)
    events, facts = [], []
    for record in corpus["records"]:
        source = "event-" + record["id"]
        content = record["title"] + "\n" + record["text"]
        events.append({"id": source, "time": "2026-01-01T12:00:00Z",
                       "user": content, "assistant": "", "source_kind": "conversation"})
        facts.append({
            "id": record["id"], "text": content, "subject": "user",
            "predicate": record["id"], "value": record["text"], "source_ids": [source],
            "date": "2026-01-01", "source_kind": "user", "fact_type": "user_fact",
            "status": "active", "entities": [], "supersedes": [], "replaces_prior": False,
            "quotes": [{"source_id": source, "speaker": "user", "quote": content}],
        })

    model = CandidateF(events, {"facts": facts}, {"documents": {}, "queries": {}})
    results = {}
    for query in corpus["queries"]:
        result = model.retrieve(query["text"], fact_packets=3, event_candidates=0,
                                now=datetime(2026, 1, 2, 12), lang="en")
        diagnostics = result["diagnostics"]
        if diagnostics["retrieval_mode"] != "BM25":
            raise RuntimeError("Unexpected OpenAmika retrieval mode")
        results[query["id"]] = diagnostics["selected_record_ids"]
    json.dump(results, sys.stdout)


if __name__ == "__main__":
    main()
