"""共享契约 A（V0.2.0）：后端 Pydantic 模型，字段与 types.ts / contract.md 一致。

蓝图 §4.5/§4.6/§4.8/§5.1/§6.2；Transcript/Line/Word 沿用现有项目 models.py 的 JSON 结构。
V0.2.0（S1.5）：新增 WrongWord 错题本模型（导出 learning-export.json 的 wrongWords 字段）。
"""
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

CONTRACT_VERSION = "0.2.0"


class Word(BaseModel):
    """词级时间戳（毫秒）。"""

    text: str
    start_ms: int
    end_ms: int


class Line(BaseModel):
    """句子（含词级明细与句译文）。"""

    text: str
    start_ms: int
    end_ms: int
    words: List[Word] = Field(default_factory=list)
    translation: str = ""


class Transcript(BaseModel):
    """听力转写结果。"""

    lines: List[Line] = Field(default_factory=list)
    source_path: str = ""


class WordRecord(BaseModel):
    """单词内容记录；收藏标记属于 Card，不在此。"""

    word: str
    phonetic_uk: str = ""
    phonetic_us: str = ""
    trans: str = ""
    pos: str = ""
    tags: List[str] = Field(default_factory=list)
    freq: int = 0


Rating = Literal["again", "hard", "good", "easy"]


class Card(BaseModel):
    """学习卡片（ts-fsrs 派生状态）。"""

    cardKey: str
    deck: str
    word: str
    state: Literal[0, 1, 2, 3] = 0
    stability: float = 0.0
    difficulty: float = 0.0
    due: str = ""
    reps: int = 0
    lapses: int = 0
    lastReview: str = ""
    favorite: bool = False


class ReviewLog(BaseModel):
    """复习日志（append-only，同步核心）。"""

    cardKey: str
    rating: Rating
    reviewedAt: str
    elapsedMs: int


class Deck(BaseModel):
    """词书定义。"""

    id: str
    name: str
    type: Literal["builtin", "custom"]
    words: List[str] = Field(default_factory=list)


class WrongWord(BaseModel):
    """错题本记录（V0.2.0 / S1.5，蓝图 §4.8）：按 word@deck 唯一。"""

    word: str
    deck: str
    wrongCount: int = 0
    reviewCount: int = 0
    addedAt: str = ""
    lastWrongAt: str = ""
    lastReviewAt: str = ""


class MaterialManifestItem(BaseModel):
    """素材包 manifest 条目。"""

    id: str
    title: str
    audio: str
    durationMs: int
    sourceTag: str
    tags: List[str] = Field(default_factory=list)
    transcript: Optional[str] = None
    translated: bool = False


class MaterialManifest(BaseModel):
    """素材包 manifest。"""

    format: Literal["listen-material"] = "listen-material"
    version: str
    exportedAt: str
    materials: List[MaterialManifestItem] = Field(default_factory=list)


class Message(BaseModel):
    """对话消息（后端 SQLite messages 表）。"""

    conversationId: str
    role: Literal["user", "assistant"]
    textEn: str = ""
    textZh: str = ""
    audioPath: Optional[str] = None
    createdAt: str
