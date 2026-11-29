"""What the model reads out of one job posting.

The values match the labelled eval set (apps/api/eval/jobs.jsonl) and the
baseline reader (apps/api/src/eval/baseline.ts), so the model is measured by
the same rules: tests/test_schemas.py fails when the two lists drift apart.

Every field is required, an unknown one is nullable rather than missing, and
extra keys are refused: that is the shape strict structured output needs.
"""

from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

RoleFamily = Literal[
    "frontend",
    "backend",
    "fullstack",
    "mobile",
    "ai",
    "data",
    "devops",
    "architect",
    "solutions",
    "design",
    "management",
    "other_tech",
    "non_tech",
]

Level = Literal["junior", "mid", "senior", "staff", "principal", "lead", "unstated"]

WorkMode = Literal["remote", "hybrid", "office", "unstated"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Salary(Strict):
    min: float | None = Field(
        ge=0, allow_inf_nan=False, description="Lowest pay in the range, or null"
    )
    max: float | None = Field(
        ge=0, allow_inf_nan=False, description="Highest pay in the range, or null"
    )
    currency: str = Field(
        pattern=r"^[A-Z]{3}$", description="ISO 4217 code, e.g. USD, EUR, PLN"
    )
    period: Literal["year", "month", "day", "hour"]

    @model_validator(mode="after")
    def check_range(self) -> Self:
        if self.min is None and self.max is None:
            raise ValueError("a salary needs min, max or both")
        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("min is above max")
        return self


# One required skill, or alternatives any of which will do: ["React", "Vue"]
# for "React or Vue". The eval set writes the same group as "React | Vue"
SkillGroup = list[str]


class JobExtraction(Strict):
    role_family: RoleFamily
    level: list[Level] = Field(
        min_length=1,
        max_length=2,
        description=(
            "The level from the title first, or a range as the title gives it "
            '(["mid", "senior"] for Middle/Senior); from the years asked only '
            'when the title has none; ["unstated"] when neither says'
        ),
    )
    work_mode: WorkMode
    allowed_countries: list[str] = Field(
        description="Countries the posting allows, as written; the text wins "
        "over a wider location line"
    )
    allowed_regions: list[str] = Field(
        description='Regions it allows ("EU", "Europe", "Worldwide")'
    )
    salary: Salary | None
    must_have: list[SkillGroup] = Field(
        description="From the requirements list only, not from the duties"
    )
    nice_to_have: list[SkillGroup] = Field(
        description="Skills the posting marks as a plus: nice to have, preferred, bonus"
    )
    summary: str = Field(max_length=400, description="Two sentences at most")

    @model_validator(mode="after")
    def check_level(self) -> Self:
        if "unstated" in self.level and len(self.level) > 1:
            raise ValueError("unstated can't be part of a range")
        if len(set(self.level)) != len(self.level):
            raise ValueError("a range needs two different levels")
        return self

    @model_validator(mode="after")
    def check_skill_groups(self) -> Self:
        for group in (*self.must_have, *self.nice_to_have):
            if not group or any(not skill.strip() for skill in group):
                raise ValueError("a skill group needs at least one named skill")
        return self
