"""Manual assignment DTOs aligned with UC 2.7 / architecture scenario 7."""

from typing import Annotated, Literal, Optional

from pydantic import (
    AnyHttpUrl,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictStr,
    TypeAdapter,
    field_validator,
    model_validator,
)

