import unittest
from unittest.mock import Mock, mock_open, patch

from app.services.ai.gemini import GeminiService


class GeminiLoggingTests(unittest.TestCase):
    def test_success_log_formats_model_and_extracted_task_count(self):
        client = Mock()
        client.models.generate_content.return_value.text = (
            '{"tasks": [], "no_task_reason": null}'
        )

        service = GeminiService(models=["test-model"])
        with patch("builtins.open", mock_open(read_data="prompt")):
            with self.assertLogs("app.services.ai.gemini", level="INFO") as captured:
                result = service.extract_task_helper(client, {})

        self.assertEqual(result.tasks, [])
        self.assertEqual(
            captured.output,
            [
                "INFO:app.services.ai.gemini:Task extraction succeeded using model "
                "test-model with 0 tasks extracted"
            ],
        )


if __name__ == "__main__":
    unittest.main()
