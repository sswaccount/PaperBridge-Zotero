#!/usr/bin/env python3
"""Search local Zotero items, resolve PDFs, and attach results. stdout is JSON."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import time
import uuid


def request(data_dir, payload, file=None):
    inbox = data_dir.expanduser() / ".paperbridge-cli"
    if not inbox.is_dir():
        raise ValueError("请打开 Zotero 并安装 PaperBridge CLI Bridge，或用 --data-dir 指定数据目录")
    task = inbox / ("task-" + uuid.uuid4().hex + ".json")
    files = task.with_suffix(".json.files")
    temp = task.with_suffix(".tmp")
    reply = task.with_suffix(".json.reply")
    try:
        if file:
            suffix = file.suffix.lower()
            if suffix not in {".md", ".pdf"}:
                raise ValueError("附件支持 Markdown (.md) 和 PDF")
            files.mkdir(mode=0o700)
            copied = files / "input"
            with file.open("rb") as source, copied.open("wb") as dest:
                shutil.copyfileobj(source, dest)
            with copied.open("rb") as stream:
                if suffix == ".pdf" and stream.read(5) != b"%PDF-":
                    raise ValueError("结果文件不是 PDF")
                stream.seek(0)
                digest = hashlib.sha256()
                for block in iter(lambda: stream.read(1 << 20), b""):
                    digest.update(block)
            payload["blob"] = digest.hexdigest() + suffix
            copied.rename(files / ("PaperBridge-" + payload["blob"]))
        temp.write_text(json.dumps(payload), encoding="utf-8")
        temp.replace(task)
    except BaseException:
        temp.unlink(missing_ok=True)
        if files.exists():
            shutil.rmtree(files)
        raise
    deadline = time.monotonic() + 60
    while not reply.is_file():
        if time.monotonic() >= deadline:
            raise ValueError("Zotero 尚未回执，请检查已打开相应资料库和插件。已排队请求可在启动后完成。")
        time.sleep(0.15)
    # Plugin removes the request before the client removes the reply.
    result = json.loads(reply.read_text(encoding="utf-8"))
    if not task.exists():
        reply.unlink(missing_ok=True)
    if not result["ok"]:
        raise ValueError(result["error"])
    return result


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path(os.environ.get("ZOTERO_DATA_DIR", "~/Zotero")))
    cmd = parser.add_subparsers(dest="cmd", required=True)
    cmd.add_parser("search", help="按标题检索个人库").add_argument("query")
    cmd.add_parser("resolve", help="列出 PDF 附件与本地原文路径").add_argument("key")
    attach = cmd.add_parser("attach", help="将 PDF 或 Markdown 添加为同一父条目的附件")
    attach.add_argument("key")
    attach.add_argument("file", type=Path)
    attach.add_argument("--title")
    args = parser.parse_args()
    if args.cmd == "search":
        return request(args.data_dir, {"action": "search", "query": args.query})
    if args.cmd == "attach":
        return request(args.data_dir, {"action": "attach", "key": args.key,
                       "title": args.title or args.file.stem}, args.file.expanduser())
    return request(args.data_dir, {"action": "resolve", "key": args.key})


if __name__ == "__main__":
    try:
        result = run()
    except (OSError, ValueError, KeyError) as error:
        result = {"ok": False, "error": str(error)}
    except KeyboardInterrupt:
        sys.exit(130)
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(0 if result["ok"] else 1)
