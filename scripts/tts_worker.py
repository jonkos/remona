#!/usr/bin/env python3
"""Persistent Kokoro TTS worker.

Loads the model once and then serves JSON-lines requests on stdin:
  {"id": "1", "text": "...", "out": "/path/out.wav", "voice": "af_heart", "lang": "en-us", "speed": 1.0}
Answers with {"id": "1", "ok": true} or {"id": "1", "ok": false, "error": "..."}.
"""
import argparse
import json
import sys

import soundfile as sf
from kokoro_onnx import Kokoro


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--voices", required=True)
    parser.add_argument("--voice", default="af_heart")
    parser.add_argument("--lang", default="en-us")
    parser.add_argument("--speed", type=float, default=1.0)
    args = parser.parse_args()

    kokoro = Kokoro(args.model, args.voices)
    print(json.dumps({"ready": True}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = {}
        try:
            req = json.loads(line)
            text = str(req.get("text", "")).strip()
            out = req.get("out")
            if not text or not out:
                raise ValueError("text and out are required")
            voice = req.get("voice") or args.voice
            lang = req.get("lang") or args.lang
            speed = float(req.get("speed") or args.speed)
            samples, sample_rate = kokoro.create(text, voice=voice, speed=speed, lang=lang)
            sf.write(out, samples, sample_rate)
            print(json.dumps({"id": req.get("id"), "ok": True, "out": out}), flush=True)
        except Exception as exc:  # noqa: BLE001 - report per-request errors to Node
            print(
                json.dumps({"id": req.get("id"), "ok": False, "error": str(exc)}),
                flush=True,
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
