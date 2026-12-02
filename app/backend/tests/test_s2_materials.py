"""S2 自测：素材库（导入/CRUD/导出→导入往返/素材包安全校验）。用法：python tests/test_s2_materials.py"""
from __future__ import annotations

import io
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app import config as app_config  # noqa: E402
from app import db as dbmod  # noqa: E402
from app.schema import Line, Transcript, Word  # noqa: E402
from app.services import materials as svc  # noqa: E402


def make_cfg(tmp_root: Path) -> dict:
    cfg = app_config.load_config()
    cfg["listen"] = dict(cfg.get("listen") or {})
    cfg["listen"]["library_root"] = str(tmp_root / "library")
    cfg["listen"]["download_dir"] = "downloads"
    return cfg


def main() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="s2_materials_"))
    # 隔离数据库与素材库（避免污染真实 app.db / backend/library）
    tmp_db = tmp / "app.db"
    dbmod.DB_PATH = tmp_db
    svc.DB_PATH = tmp_db
    dbmod.init_db()
    cfg = make_cfg(tmp)
    try:
        sample = BACKEND_DIR / "data" / "exp" / "sample60.mp3"
        if not sample.exists():
            print("SKIP: 缺少样例音频 data/exp/sample60.mp3")
            return
        data = sample.read_bytes()

        # 1) 导入 + 列表
        material = svc.import_audio(cfg, "六级听力样例.mp3", data, title="六级听力样例",
                                    source_tag="cet6", tags=["真题"])
        assert material["id"].startswith("mat-")
        assert material["duration_ms"] > 0
        assert material["tags"] == ["真题"]
        listed = svc.list_materials(cfg)
        assert len(listed) == 1 and listed[0]["id"] == material["id"]

        # 2) 转写保存/读取（契约 Transcript）
        transcript = Transcript(lines=[
            Line(text="Hello world.", start_ms=0, end_ms=1000,
                 words=[Word(text="Hello", start_ms=0, end_ms=500),
                        Word(text="world.", start_ms=500, end_ms=1000)])])
        svc.save_transcript(cfg, material["id"], transcript)
        loaded = svc.load_transcript(cfg, material["id"])
        assert loaded is not None and loaded.lines[0].text == "Hello world."
        assert svc.get_material(cfg, material["id"])["transcript_path"]

        # 3) 片段
        clip = svc.create_clip(cfg, material["id"], 0, 2000, name="片段一", tags=["测试"])
        assert clip["text_en"] == "Hello world."
        assert Path(svc.clip_audio_path(cfg, clip)).exists()
        assert len(svc.list_clips(cfg)) == 1
        svc.delete_clip(cfg, clip["id"])
        assert len(svc.list_clips(cfg)) == 0

        # 4) 导出 → 删除 → 导入还原（同一库验证往返与去重）
        package = svc.export_zip(cfg, [material["id"]])
        assert len(package) > 0
        with zipfile.ZipFile(io.BytesIO(package)) as zf:
            names = zf.namelist()
            assert "manifest.json" in names
            assert any(n.startswith("audio/") for n in names)
            assert any(n.startswith("transcripts/") for n in names)
        svc.delete_material(cfg, material["id"])
        result = svc.import_zip(cfg, package)
        assert result["imported"] == [material["id"]], result
        again = svc.import_zip(cfg, package)
        assert again["skipped"] == [material["id"]], again
        assert svc.load_transcript(cfg, material["id"]) is not None
        assert svc.get_material(cfg, material["id"])["translated"] is False

        # 5) 安全校验：路径穿越 / 缺 manifest / 非法 format
        bad = io.BytesIO()
        with zipfile.ZipFile(bad, "w") as zf:
            zf.writestr("manifest.json", '{"format":"listen-material","version":"0.1.0","materials":[{"id":"mat-bad00001","audio":"../evil.mp3","transcript":null,"durationMs":0,"sourceTag":"other","tags":[],"title":"bad"}]}')
            zf.writestr("../evil.mp3", b"x")
        bad_result = svc.import_zip(cfg, bad.getvalue())
        assert bad_result["imported"] == [] and bad_result["errors"], bad_result
        try:
            svc.import_zip(cfg, b"not a zip")
            raise AssertionError("非法 zip 应被拒绝")
        except ValueError:
            pass
        bad_format = io.BytesIO()
        with zipfile.ZipFile(bad_format, "w") as zf:
            zf.writestr("manifest.json", '{"format":"other","version":"0.1.0","materials":[]}')
        try:
            svc.import_zip(cfg, bad_format.getvalue())
            raise AssertionError("format 不匹配应被拒绝")
        except ValueError:
            pass

        # 5b) S6.6（SEC-02）：manifest.id 路径穿越必须被拒绝，且库根之外不得落文件
        lib_root = Path(cfg["listen"]["library_root"]).resolve()
        escape_dir = tmp / "escape_s66"
        trav = io.BytesIO()
        with zipfile.ZipFile(trav, "w") as zf:
            for bad_id in ("mat-../../escape_s66", "mat-abc", "mat-../x", "MAT-1234ABCD"):
                zf.writestr(f"audio/{bad_id.replace('/', '_')}.mp3", b"x")
            zf.writestr(
                "manifest.json",
                '{"format":"listen-material","version":"0.1.0","materials":['
                '{"id":"mat-../../escape_s66","audio":"audio/mat-.._.._escape_s66.mp3","transcript":null,"durationMs":0,"sourceTag":"other","tags":[],"title":"t1"},'
                '{"id":"mat-abc","audio":"audio/mat-abc.mp3","transcript":null,"durationMs":0,"sourceTag":"other","tags":[],"title":"t2"},'
                '{"id":"mat-../x","audio":"audio/mat-.._x.mp3","transcript":null,"durationMs":0,"sourceTag":"other","tags":[],"title":"t3"},'
                '{"id":"MAT-1234ABCD","audio":"audio/MAT-1234ABCD.mp3","transcript":null,"durationMs":0,"sourceTag":"other","tags":[],"title":"t4"}'
                "]}",
            )
        trav_result = svc.import_zip(cfg, trav.getvalue())
        assert trav_result["imported"] == [], trav_result
        assert len(trav_result["errors"]) == 4, trav_result
        assert not escape_dir.exists(), "id 穿越不应在素材库外创建目录"
        outside = [p for p in tmp.rglob("*escape*")]
        assert outside == [], outside
        assert not (lib_root.parent / "escape_s66").exists()
        assert not any(lib_root.rglob("*escape*")), "库内也不应出现穿越目录"

        # 6) 删除素材（连同转写与片段）
        svc.delete_material(cfg, material["id"])
        assert svc.get_material(cfg, material["id"]) is None
        assert svc.list_clips(cfg) == []
        print("test_materials: OK（导入/转写/片段/导出导入往返/安全校验/删除）")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
