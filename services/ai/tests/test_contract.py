"""The contract with NestJS: both sides check one example answer.

apps/api/src/ai/extraction.ts (zod) parses the same file in its tests, so
a field renamed or a value added on one side only fails a test there or here.
"""

import json
from pathlib import Path

from careeroops_ai.extract import ExtractJobResponse
from careeroops_ai.schemas import JobExtraction

EXAMPLE = (
    Path(__file__).resolve().parents[3] / "apps/api/src/ai/extract-job.example.json"
)


def test_the_shared_example_is_a_valid_response() -> None:
    raw = json.loads(EXAMPLE.read_text())
    parsed = ExtractJobResponse.model_validate(raw)
    assert parsed.model_dump(mode="json") == raw


def test_the_response_has_exactly_the_example_fields() -> None:
    raw = json.loads(EXAMPLE.read_text())
    assert set(ExtractJobResponse.model_fields) == set(raw)
    assert set(JobExtraction.model_fields) == set(raw["data"])
