import unittest
from pathlib import Path

from ai_service.config import DEFAULT_AI_DATA_DIR, get_ai_data_dir


class ConfigTests(unittest.TestCase):
    def test_default_ai_data_dir_is_preserved(self) -> None:
        self.assertEqual(get_ai_data_dir({}), DEFAULT_AI_DATA_DIR)
        self.assertEqual(get_ai_data_dir({"AI_DATA_DIR": "   "}), DEFAULT_AI_DATA_DIR)

    def test_explicit_ai_data_dir_is_resolved(self) -> None:
        configured = Path("relative-ai-index")
        actual = get_ai_data_dir({"AI_DATA_DIR": str(configured)})

        self.assertEqual(actual, configured.resolve())


if __name__ == "__main__":
    unittest.main()
