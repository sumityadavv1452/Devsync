from typing import Literal

from pydantic import BaseModel


class ServiceCheck(BaseModel):
    status: Literal["up", "down"]
    detail: str | None = None


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app: str
    version: str
    environment: str
    services: dict[str, ServiceCheck]
