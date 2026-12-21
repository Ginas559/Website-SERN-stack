"""Collect live search rankings for an approved ground-truth dataset.

evaluation.py scores a stored rankings file and never calls the provider, so
this is the piece that produces that file from a running ai_service.
"""

import argparse
import json
from pathlib import Path
from typing import Any

import httpx

from ai_service.evaluation import load_ground_truth


def collect_rankings(
    dataset: dict[str, Any],
    base_url: str,
    top_k: int,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    own_client = client is None
    if own_client:
        client = httpx.Client(base_url=base_url, timeout=60)
    rankings = []
    try:
        for entry in dataset["metadata_supported_mappings"]:
            response = client.post("/search", json={"query": entry["query"], "topK": top_k})
            response.raise_for_status()
            results = response.json()["results"]
            rankings.append(
                {
                    "query_id": entry["query_id"],
                    "ranked_ids": [int(hit["bookId"]) for hit in results],
                    "scores": [float(hit["score"]) for hit in results],
                }
            )
    finally:
        if own_client:
            client.close()
    return {"dataset_id": dataset.get("dataset_id"), "top_k": top_k, "rankings": rankings}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--base-url", default="http://127.0.0.1:8001")
    parser.add_argument("--top-k", type=int, default=10)
    args = parser.parse_args(argv)

    dataset = load_ground_truth(args.dataset)
    payload = collect_rankings(dataset, args.base_url, args.top_k)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    expected = {entry["query_id"]: set(entry["expected_book_ids"]) for entry in
                dataset["metadata_supported_mappings"]}
    for ranking in payload["rankings"]:
        hit = next(
            (
                rank
                for rank, book_id in enumerate(ranking["ranked_ids"], start=1)
                if book_id in expected[ranking["query_id"]]
            ),
            None,
        )
        print(f"{ranking['query_id']}: first expected rank {hit}")
    print(f"wrote {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
