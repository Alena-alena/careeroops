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


CV_EXAMPLE = EXAMPLE.parent / "parse-cv.example.json"


def test_the_shared_parse_cv_example_is_a_valid_response() -> None:
    from careeroops_ai.cv import CvDraft, ParseCvResponse

    raw = json.loads(CV_EXAMPLE.read_text())
    parsed = ParseCvResponse.model_validate(raw)
    assert parsed.model_dump(mode="json") == raw
    assert set(ParseCvResponse.model_fields) == set(raw)
    assert set(CvDraft.model_fields) == set(raw["draft"])


FIT_EXAMPLE = EXAMPLE.parent / "assess-fit.example.json"


def test_the_shared_assess_fit_example_is_a_valid_response() -> None:
    from careeroops_ai.fit import (
        AssessFitResponse,
        FitAssessment,
        Requirement,
        coverage,
    )

    raw = json.loads(FIT_EXAMPLE.read_text())
    parsed = AssessFitResponse.model_validate(raw)
    assert parsed.model_dump(mode="json") == raw
    assert set(AssessFitResponse.model_fields) == set(raw)
    assert set(FitAssessment.model_fields) == set(raw["assessment"])
    assert set(Requirement.model_fields) == set(raw["assessment"]["requirements"][0])
    # The example's coverage is the one code counts from its list
    assert parsed.assessment is not None
    assert coverage(parsed.assessment) == raw["coverage"]


RESUME_EXAMPLE = EXAMPLE.parent / "tailor-resume.example.json"


def test_the_shared_tailor_resume_example_is_a_valid_response() -> None:
    from careeroops_ai.resume import (
        ResumeLine,
        ResumeRole,
        SkillGroup,
        TailoredResume,
        TailorResumeResponse,
    )

    raw = json.loads(RESUME_EXAMPLE.read_text())
    parsed = TailorResumeResponse.model_validate(raw)
    assert parsed.model_dump(mode="json") == raw
    assert set(TailorResumeResponse.model_fields) == set(raw)
    resume = raw["resume"]
    assert set(TailoredResume.model_fields) == set(resume)
    assert set(ResumeLine.model_fields) == set(resume["summary"])
    assert set(ResumeRole.model_fields) == set(resume["experience"][0])
    assert set(SkillGroup.model_fields) == set(resume["skill_groups"][0])


LETTER_EXAMPLE = EXAMPLE.parent / "write-letter.example.json"


def test_the_shared_write_letter_example_is_a_valid_response() -> None:
    from careeroops_ai.letter import Letter, LetterText, WriteLetterResponse

    raw = json.loads(LETTER_EXAMPLE.read_text())
    parsed = WriteLetterResponse.model_validate(raw)
    assert parsed.model_dump(mode="json") == raw
    assert set(WriteLetterResponse.model_fields) == set(raw)
    assert set(Letter.model_fields) == set(raw["letter"])
    assert set(LetterText.model_fields) == set(raw["letter"]["cover_letter"])
