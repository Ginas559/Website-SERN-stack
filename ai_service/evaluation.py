import argparse
import json
from pathlib import Path
from typing import Any


class GroundTruthDatasetError(Exception):
    pass


class GroundTruthApprovalRequiredError(GroundTruthDatasetError):
    pass


def load_ground_truth(dataset_path: Path) -> dict[str, Any]:
    try:
        dataset = json.loads(Path(dataset_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise GroundTruthDatasetError("Ground-truth dataset is missing or invalid.") from error

    if not isinstance(dataset, dict):
        raise GroundTruthDatasetError("Ground-truth dataset must be an object.")

    entries = dataset.get("metadata_supported_mappings")
    if not isinstance(entries, list) or not entries:
        raise GroundTruthDatasetError("Ground-truth mappings are missing.")

    query_ids: set[str] = set()
    for entry in entries:
        if not isinstance(entry, dict):
            raise GroundTruthDatasetError("A ground-truth mapping is invalid.")
        query_id = entry.get("query_id")
        expected_ids = entry.get("expected_book_ids")
        if (
            not isinstance(query_id, str)
            or not query_id
            or query_id in query_ids
            or not isinstance(expected_ids, list)
            or not expected_ids
            or any(type(book_id) is not int or book_id <= 0 for book_id in expected_ids)
        ):
            raise GroundTruthDatasetError("A ground-truth mapping has invalid IDs.")
        query_ids.add(query_id)

    return dataset


def _recall_at(ranked_ids: list[int], expected_ids: list[int], k: int) -> float:
    return 1.0 if set(ranked_ids[:k]).intersection(expected_ids) else 0.0


def evaluate_rankings(
    dataset: dict[str, Any],
    rankings: dict[str, list[int]],
) -> dict[str, Any]:
    if dataset.get("evaluation_status") != "approved":
        raise GroundTruthApprovalRequiredError(
            "Ground-truth dataset requires domain-owner approval."
        )

    entries = dataset["metadata_supported_mappings"]
    missing: list[str] = []
    duplicate: list[str] = []
    recalls = {1: [], 5: [], 10: []}
    reciprocal_ranks: list[float] = []

    for entry in entries:
        query_id = entry["query_id"]
        ranked_ids = rankings.get(query_id)
        if not isinstance(ranked_ids, list):
            missing.append(query_id)
            continue
        if any(type(book_id) is not int or book_id <= 0 for book_id in ranked_ids):
            raise GroundTruthDatasetError(f"Ranking has invalid IDs: {query_id}.")
        if len(set(ranked_ids)) != len(ranked_ids):
            duplicate.append(query_id)

        expected_ids = entry["expected_book_ids"]
        for k in recalls:
            recalls[k].append(_recall_at(ranked_ids, expected_ids, k))

        first_rank = next(
            (
                rank
                for rank, book_id in enumerate(ranked_ids, start=1)
                if book_id in expected_ids
            ),
            None,
        )
        reciprocal_ranks.append(1.0 / first_rank if first_rank is not None else 0.0)

    if missing:
        raise GroundTruthDatasetError(
            f"Rankings are missing for query IDs: {', '.join(missing)}."
        )

    count = len(entries)
    return {
        "query_count": count,
        "recall_at_1": sum(recalls[1]) / count,
        "recall_at_5": sum(recalls[5]) / count,
        "recall_at_10": sum(recalls[10]) / count,
        "mrr": sum(reciprocal_ranks) / count,
        "duplicate_result_query_ids": duplicate,
    }


def load_rankings(rankings_path: Path) -> dict[str, list[int]]:
    try:
        payload = json.loads(Path(rankings_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise GroundTruthDatasetError("Ranking file is missing or invalid.") from error

    if not isinstance(payload, dict) or not isinstance(payload.get("rankings"), list):
        raise GroundTruthDatasetError("Ranking file must contain a rankings list.")

    rankings: dict[str, list[int]] = {}
    for ranking in payload["rankings"]:
        if not isinstance(ranking, dict):
            raise GroundTruthDatasetError("A ranking entry is invalid.")
        query_id = ranking.get("query_id")
        ranked_ids = ranking.get("ranked_ids")
        if (
            not isinstance(query_id, str)
            or not query_id
            or query_id in rankings
            or not isinstance(ranked_ids, list)
        ):
            raise GroundTruthDatasetError("A ranking entry has invalid IDs.")
        rankings[query_id] = ranked_ids

    return rankings


def run_evaluation(dataset_path: Path, rankings_path: Path) -> dict[str, Any]:
    dataset = load_ground_truth(dataset_path)
    if dataset.get("evaluation_status") != "approved":
        raise GroundTruthApprovalRequiredError(
            "Ground-truth dataset requires domain-owner approval."
        )
    rankings = load_rankings(rankings_path)
    return evaluate_rankings(dataset, rankings)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Evaluate approved ground-truth rankings without calling an AI provider."
    )
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--rankings", type=Path, required=True)
    args = parser.parse_args(argv)

    try:
        result = run_evaluation(args.dataset, args.rankings)
    except GroundTruthDatasetError as error:
        parser.error(str(error))

    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
