import re
from pathlib import Path
from typing import Any, get_args

import pytest
from pydantic import ValidationError

from careeroops_ai.schemas import JobExtraction, Level, RoleFamily

BASELINE = Path(__file__).parents[3] / "apps/api/src/eval/baseline.ts"


def valid(**over: Any) -> dict[str, Any]:
    return {
        "role_family": "frontend",
        "level": ["senior"],
        "work_mode": "remote",
        "allowed_countries": ["Poland"],
        "allowed_regions": [],
        "salary": {"min": 35, "max": 45, "currency": "EUR", "period": "hour"},
        "must_have": [["React"], ["React", "Vue"]],
        "nice_to_have": [],
        "summary": "Senior React developer for a bank, B2B contract.",
        **over,
    }


def ts_list(name: str) -> list[str]:
    """The string array `export const NAME = [...]` in baseline.ts."""
    match = re.search(rf"export const {name} = \[(.*?)\]", BASELINE.read_text(), re.S)
    assert match, f"{name} not found in {BASELINE}"
    return re.findall(r"'([^']+)'", match.group(1))


def test_roles_and_levels_match_the_baseline() -> None:
    assert list(get_args(RoleFamily)) == ts_list("ROLES")
    assert list(get_args(Level)) == ts_list("LEVELS")


def test_reads_a_full_extraction() -> None:
    job = JobExtraction.model_validate(valid())
    assert job.must_have == [["React"], ["React", "Vue"]]


def test_a_level_range_as_the_title_gives_it() -> None:
    assert JobExtraction.model_validate(valid(level=["mid", "senior"])).level == [
        "mid",
        "senior",
    ]


@pytest.mark.parametrize(
    "over",
    [
        {"level": []},
        {"level": ["mid", "senior", "lead"]},
        {"level": ["unstated", "mid"]},
        {"level": ["mid", "mid"]},
        {"level": ["intern"]},
        {"role_family": "backend developer"},
        {"work_mode": "anywhere"},
        {"must_have": [[]]},
        {"nice_to_have": [["  "]]},
        {"summary": "x" * 401},
        {"extra": "field"},
    ],
)
def test_refuses_what_the_rules_dont_allow(over: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        JobExtraction.model_validate(valid(**over))


def test_every_field_is_required_even_when_null() -> None:
    data = valid()
    del data["salary"]
    with pytest.raises(ValidationError):
        JobExtraction.model_validate(data)
    assert JobExtraction.model_validate(valid(salary=None)).salary is None


@pytest.mark.parametrize(
    "salary",
    [
        {"min": None, "max": None, "currency": "USD", "period": "year"},
        {"min": 200, "max": 100, "currency": "USD", "period": "year"},
        {"min": 100, "max": 200, "currency": "usd", "period": "year"},
        {"min": 100, "max": 200, "currency": "USD", "period": "week"},
        {"min": -1, "max": 200, "currency": "USD", "period": "year"},
        {"min": float("nan"), "max": 200, "currency": "USD", "period": "year"},
        {"min": 100, "max": float("inf"), "currency": "USD", "period": "year"},
    ],
)
def test_refuses_a_broken_salary(salary: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        JobExtraction.model_validate(valid(salary=salary))


def test_one_sided_salary_is_fine() -> None:
    salary = {"min": 130000, "max": None, "currency": "USD", "period": "year"}
    assert JobExtraction.model_validate(valid(salary=salary)).salary is not None


def test_json_schema_is_closed_and_fully_required() -> None:
    """What strict structured output asks of a schema."""
    schema = JobExtraction.model_json_schema()
    for obj in [schema, *schema["$defs"].values()]:
        if obj.get("type") == "object":
            assert obj["additionalProperties"] is False
            assert set(obj["required"]) == set(obj["properties"])
