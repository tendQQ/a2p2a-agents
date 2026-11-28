#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""示例插件：外接进程 + **Python**（证明"任何语言都能给深加能力"）。

协议：一行一个 JSON，v=1。见 docs/PLUGIN.md §4。
"""
import json
import sys

TOOLS = [
    {
        "name": "py_wordcount",
        "description": "Count characters and lines of a text (Python plugin).",
        "parameters": {"text": {"type": "string"}},
        "required": ["text"],
        "scope": "both",
    }
]


def send(obj):
    sys.stdout.write(json.dumps({"v": 1, **obj}, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        kind = msg.get("type")
        if kind == "init":
            send({"type": "ready", "tools": TOOLS})
        elif kind == "tool":
            text = str((msg.get("args") or {}).get("text", ""))
            send({"type": "result", "id": msg["id"], "ok": True,
                  "result": {"chars": len(text), "lines": len(text.splitlines()) or 1}})
        elif kind == "command":
            send({"type": "result", "id": msg["id"], "ok": True, "result": "python 插件在跑"})
        elif kind == "shutdown":
            break
        # 其它消息（event / outgoing）本示例不关心


if __name__ == "__main__":
    main()
