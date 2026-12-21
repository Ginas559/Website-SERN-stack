import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from ai_service.activation import (
    ActivationValidationError,
    validate_activation_candidate,
)


class ActivationTests(unittest.TestCase):
    def test_candidate_is_validated_and_runtime_count_is_checked(self) -> None:
        manifest = {"build_id": "test-build", "vector_count": 118}
        runtime_index = SimpleNamespace(indexed_books=118)

        with (
            patch(
                "ai_service.activation.validate_artifacts",
                return_value=manifest,
            ),
            patch(
                "ai_service.activation.BookFaissIndex.load",
                return_value=runtime_index,
            ),
        ):
            actual = validate_activation_candidate(Path("candidate"))

        self.assertEqual(actual, manifest)

    def test_runtime_count_mismatch_is_rejected(self) -> None:
        manifest = {"build_id": "test-build", "vector_count": 118}
        runtime_index = SimpleNamespace(indexed_books=117)

        with (
            patch(
                "ai_service.activation.validate_artifacts",
                return_value=manifest,
            ),
            patch(
                "ai_service.activation.BookFaissIndex.load",
                return_value=runtime_index,
            ),
        ):
            with self.assertRaises(ActivationValidationError):
                validate_activation_candidate(Path("candidate"))


if __name__ == "__main__":
    unittest.main()
