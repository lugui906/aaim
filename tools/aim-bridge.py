#!/usr/bin/python3
# -*- coding: utf-8 -*-
"""aim —— 把 chindows-search 面板搜索框接到 Aaim 后端。

扩展的调用约定（不可改）：
    /bin/aim newrun <query>
    stdout = 回答正文；非零退出 = 让扩展回退到 Ollama。

行为：
  * 优先调本机 Aaim 的 POST http://127.0.0.1:8731/api/chat
  * Aaim 未运行 / 出错 / 无输出 -> 退出码 1（扩展自动回落 Ollama，离线也能用）
  * Aaim 的响应是 NDJSON 流：{"aim_usage":...} / {"aim_phase":...} 这类元数据行要丢掉，
    其余才是正文。
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = "http://127.0.0.1:8731/api/chat"
STATE = "http://127.0.0.1:8731/api/turn/state"
# 扩展侧超时 120s，这里留 10s 余量
TIMEOUT = 110

# 扩展会把 system prompt 和问题拼在一起传进来，取出真正的用户问题
SPLIT = "用户问题："


def alive():
    try:
        with urllib.request.urlopen(STATE, timeout=3) as r:
            r.read(64)
        return True
    except Exception:
        return False


def clean_query(raw):
    raw = raw.strip()
    if SPLIT in raw:
        raw = raw.split(SPLIT, 1)[1].strip()
    return raw


def is_meta(line):
    """Aaim 的元数据行：JSON 对象且所有键都以 aim_ 开头。"""
    s = line.strip()
    if not (s.startswith("{") and s.endswith("}")):
        return False
    try:
        o = json.loads(s)
    except Exception:
        return False
    if not isinstance(o, dict) or not o:
        return False
    return all(str(k).startswith("aim_") for k in o.keys())


def main(argv):
    if len(argv) < 2:
        sys.stderr.write("usage: aim newrun <query>\n")
        return 2
    cmd = argv[1]
    if cmd == "newrun":
        query = clean_query(" ".join(argv[2:]))
    elif cmd in ("-h", "--help", "help"):
        print("aim newrun <query>   —— 用本机 Aaim 回答问题")
        return 0
    else:
        # 兼容：未知子命令时把整串当成问题
        query = clean_query(" ".join(argv[1:]))

    if not query:
        sys.stderr.write("aim: empty query\n")
        return 2

    if not alive():
        sys.stderr.write("aim: Aaim (127.0.0.1:8731) 未运行\n")
        return 1

    body = json.dumps({
        "model": "aaim",
        "messages": [{"role": "user", "content": query}],
        "stream": False,
    }).encode("utf-8")

    req = urllib.request.Request(
        API, data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        sys.stderr.write("aim: HTTP %s\n" % e.code)
        return 1
    except Exception as e:
        sys.stderr.write("aim: %s\n" % e)
        return 1

    out = []
    for line in raw.splitlines():
        if not line.strip():
            continue
        if is_meta(line):
            continue
        out.append(line)

    text = "\n".join(out).strip()
    if not text:
        sys.stderr.write("aim: empty answer\n")
        return 1
    sys.stdout.write(text + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
