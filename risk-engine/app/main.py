"""PUSO risk engine — DEVELOPMENT/STAGING SKELETON ONLY.

It validates the contract (docs/backend/risk-engine.openapi.yaml) and answers `withheld_low_confidence` for every request: there is NO model,
NO threshold and NO score here, and none may be added without a validated model approved by a clinical owner. It refuses to start in production.
It never logs request bodies (they are health features).
"""
import hmac
import os
from typing import Dict, List

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

if os.environ.get("APP_ENV", "development") == "production":
    raise RuntimeError("the risk-engine skeleton has no validated model and must not run in production")

TOKEN = os.environ.get("RISK_ENGINE_TOKEN", "")
if len(TOKEN) < 16:
    raise RuntimeError("RISK_ENGINE_TOKEN (>= 16 chars) is required")
ENVIRONMENT = "staging" if os.environ.get("APP_ENV") == "staging" else "development"

app = FastAPI(title="PUSO risk engine (skeleton)", docs_url=None, redoc_url=None, openapi_url=None)


def auth(authorization: str = Header(default="")) -> None:
    if not hmac.compare_digest(authorization, f"Bearer {TOKEN}"):
        raise HTTPException(status_code=401, detail="unauthorized")


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str
    version: str


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str
    mean: float


class AssessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: Model
    windowDays: int = Field(ge=1, le=90)
    featureHash: str
    features: Dict[str, List[Point]]


@app.get("/healthz")
def health() -> dict:
    return {"status": "ok"}


@app.post("/v1/assess", dependencies=[Depends(auth)])
def assess(req: AssessRequest, idempotency_key: str = Header(min_length=8, max_length=128)) -> dict:
    # No model exists: say so. `validation_status` is `development`, so the backend never accepts this as an approved result.
    return {
        "model": {"code": req.model.code, "version": req.model.version, "validation_status": "development"},
        "environment": ENVIRONMENT,
        "status": "withheld_low_confidence",
        "category": None,
        "confidence": None,
        "factors": [],
        "missing": [],
    }
