import unittest
from pathlib import Path
from unittest.mock import patch

from ai_service.evaluation import (
    GroundTruthApprovalRequiredError,
    GroundTruthDatasetError,
    evaluate_rankings,
    run_evaluation,
)


def approved_dataset() -> dict:
    return {
        "evaluation_status": "approved",
        "metadata_supported_mappings": [
            {"query_id": "gt-01", "expected_book_ids": [1]},
            {"query_id": "gt-02", "expected_book_ids": [2]},
        ],
    }


class EvaluationTests(unittest.TestCase):
    def test_metrics_and_mrr_are_calculated_from_ranked_ids(self) -> None:
        result = evaluate_rankings(
            approved_dataset(),
            {
                "gt-01": [1, 99],
                "gt-02": [77, 2, 88],
            },
        )

        self.assertEqual(result["recall_at_1"], 0.5)
        self.assertEqual(result["recall_at_5"], 1.0)
        self.assertEqual(result["recall_at_10"], 1.0)
        self.assertEqual(result["mrr"], 0.75)
        self.assertEqual(result["duplicate_result_query_ids"], [])

    def test_review_dataset_is_blocked_before_evaluation(self) -> None:
        dataset = approved_dataset()
        dataset["evaluation_status"] = "blocked_pending_domain_owner_approval"

        with self.assertRaises(GroundTruthApprovalRequiredError):
            evaluate_rankings(dataset, {"gt-01": [1], "gt-02": [2]})

    def test_runner_checks_approval_before_loading_rankings(self) -> None:
        dataset = approved_dataset()
        dataset["evaluation_status"] = "blocked_pending_domain_owner_approval"

        with (
            patch(
                "ai_service.evaluation.load_ground_truth",
                return_value=dataset,
            ),
            self.assertRaises(GroundTruthApprovalRequiredError),
        ):
            run_evaluation(Path("dataset.json"), Path("missing-rankings.json"))

    def test_missing_rankings_are_reported(self) -> None:
        with self.assertRaisesRegex(GroundTruthDatasetError, "gt-02"):
            evaluate_rankings(approved_dataset(), {"gt-01": [1]})

    def test_duplicate_ranked_ids_are_reported(self) -> None:
        result = evaluate_rankings(
            approved_dataset(),
            {
                "gt-01": [1, 1],
                "gt-02": [2],
            },
        )

        self.assertEqual(result["duplicate_result_query_ids"], ["gt-01"])


if __name__ == "__main__":
    unittest.main()
