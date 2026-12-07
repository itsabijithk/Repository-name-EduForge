import pytest
from pydantic import ValidationError

from routes.assignments import AssignmentCreate, AssignmentUpdate
from routes.skills import SkillCreate, SkillUpdate
from routes.subjects import SubjectInput, SubjectUpdate


DESCRIPTION_LIMIT = 20_000


@pytest.mark.parametrize(
    "model, values",
    [
        (SubjectInput, {"name": "Biology"}),
        (SubjectUpdate, {}),
        (AssignmentCreate, {"title": "Read chapter"}),
        (AssignmentUpdate, {}),
        (SkillCreate, {"name": "Python"}),
        (SkillUpdate, {}),
    ],
)
def test_academic_descriptions_accept_the_documented_limit(model, values):
    model.model_validate({**values, "description": "x" * DESCRIPTION_LIMIT})


@pytest.mark.parametrize(
    "model, values",
    [
        (SubjectInput, {"name": "Biology"}),
        (SubjectUpdate, {}),
        (AssignmentCreate, {"title": "Read chapter"}),
        (AssignmentUpdate, {}),
        (SkillCreate, {"name": "Python"}),
        (SkillUpdate, {}),
    ],
)
def test_academic_descriptions_reject_payloads_over_the_limit(model, values):
    with pytest.raises(ValidationError):
        model.model_validate({**values, "description": "x" * (DESCRIPTION_LIMIT + 1)})
