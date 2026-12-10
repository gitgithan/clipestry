"""Request bodies for every JSON route. Field limits and validators are the API's input guard (see guard.py)."""
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from .. import guard


# ---- graph / discovery ----
class DiscoverReq(BaseModel):
    youtube_channel_url: Optional[str] = None
    event_url: Optional[str] = None
    video_id: Optional[str] = None
    topic: Optional[str] = Field(None, max_length=200)

    _v = field_validator("video_id")(lambda cls, v: guard.check_video_id(v))
    _c = field_validator("youtube_channel_url")(lambda cls, v: guard.check_youtube_url(v))
    _e = field_validator("event_url")(lambda cls, v: guard.check_public_url(v))


# ---- viewer marks ----
class KnowledgeItem(BaseModel):
    concept_id: str = Field(max_length=80)
    state: str = Field(max_length=16)


# ---- analogies / proactive / diff ----
class AnalogyReq(BaseModel):
    session_id: str
    concept_ids: Optional[list[str]] = None
    knowledge: Optional[dict[str, str]] = None   # this viewer's marks
    about: Optional[str] = Field(None, max_length=600)   # the viewer's own words, used when nothing is marked known


class TickReq(BaseModel):
    session_id: str
    t: float
    simulate: bool = False
    trigger: Optional[str] = Field(None, max_length=60)   # fire this exact trigger (a clicked timeline dot)
    knowledge: Optional[dict[str, str]] = None              # this viewer's marks
    viewer: Optional[str] = Field(None, max_length=40)      # random per-browser id, keeps "already fired" separate per viewer

    _v = field_validator("viewer")(lambda cls, v: guard.check_session_id(v) if v else v)


class DiffReq(BaseModel):
    session_id: str
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)


# ---- narration ----
_LANG = r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?$"     # en, es, zh-CN, en-US


class NarrateReq(BaseModel):
    session_id: str
    text: str = Field(max_length=800)
    sig: str = Field("", max_length=64)                # the signature the server gave this text (see services/signing.py)
    lang: Optional[str] = Field("en", max_length=8, pattern=_LANG)

    _s = field_validator("session_id")(lambda cls, v: guard.check_session_id(v))


class TranslateReq(BaseModel):
    text: str = Field(max_length=2000)
    sig: str = Field("", max_length=64)
    lang: str = Field(max_length=8, pattern=_LANG)


# ---- Lang Compare ----
class PairsReq(BaseModel):
    video_id: str
    languages: Optional[list[str]] = Field(None, max_length=4)

    _v = field_validator("video_id")(lambda cls, v: guard.check_video_id(v))


class CompareReq(BaseModel):
    a_video_id: str
    b_video_id: str
    a_lang: Optional[str] = "en"
    b_lang: Optional[str] = Field(None, max_length=8)
    window_s: Optional[int] = Field(900, ge=60, le=1800)

    _a = field_validator("a_video_id", "b_video_id")(lambda cls, v: guard.check_video_id(v))


# ---- conference ----
class ConfScanReq(BaseModel):
    channel: Optional[str] = None
    event: Optional[str] = None
    limit: int = Field(6, ge=1, le=10)
    prefer_short: bool = True
    max_new: Optional[int] = Field(None, ge=0, le=10)
    about: Optional[str] = Field(None, max_length=600)   # the viewer's own words, to rank talks for them
    catalog: Optional[str] = Field(None, max_length=80)             # the catalog the chosen talks come from (playlist:<id> for a pasted playlist)
    video_ids: Optional[list[str]] = Field(None, max_length=10)   # exact talks to scan (from /api/conference/candidates)

    @field_validator("video_ids")
    @classmethod
    def _ids(cls, v):
        return [guard.check_video_id(x) for x in v] if v else v

    _c = field_validator("channel")(lambda cls, v: guard.check_youtube_url(v))
    _e = field_validator("event")(lambda cls, v: guard.check_public_url(v))


# ---- profile ----
class SuggestTopic(BaseModel):
    key: str = Field(max_length=120)
    label: str = Field(max_length=160)
    summary: Optional[str] = Field("", max_length=400)


class SuggestReq(BaseModel):
    about: str = Field(max_length=600)
    topics: list[SuggestTopic] = Field(max_length=150)


# ---- conference catalogs ----
class ResolveReq(BaseModel):
    url: str = Field(..., min_length=1, max_length=2000)    # checked in the route (routers/catalog.py), which counts bad pastes toward a block


class ConfRequestReq(ResolveReq):
    note: Optional[str] = Field(None, max_length=300)


class RankTalk(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., max_length=300)
    abstract: str = Field("", max_length=400)   # the start of the description, so matching uses more than the title


class RankReq(BaseModel):
    about: str = Field(..., min_length=1, max_length=600)
    talks: list[RankTalk] = Field(..., max_length=300)


class FeedbackReq(BaseModel):
    kind: Literal["conference", "feature", "improvement", "problem", "other"]
    text: str = Field(..., min_length=5, max_length=600)
    area: Optional[Literal["conference-picker", "single-video", "lang-compare", "voice", "map", "other"]] = None
    rating: Optional[int] = Field(None, ge=1, le=5)
    url: Optional[str] = Field(None, max_length=2000)

    @field_validator("url")
    @classmethod
    def _url(cls, v):
        return guard.check_public_url(v.strip()) if v and v.strip() else None
