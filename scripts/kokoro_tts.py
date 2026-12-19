#!/usr/bin/env python3
"""Kokoro-82M English TTS: reads text from stdin and writes a WAV file."""
import argparse
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

parser = argparse.ArgumentParser()
parser.add_argument("--model", required=True)
parser.add_argument("--voices", required=True)
parser.add_argument("--voice", default="af_heart")
parser.add_argument("--lang", default="en-us")
parser.add_argument("--speed", type=float, default=1.0)
parser.add_argument("--out", required=True)
args = parser.parse_args()

text = sys.stdin.read().strip()
if not text:
    sys.exit("empty text")
kokoro = Kokoro(args.model, args.voices)
samples, sample_rate = kokoro.create(text, voice=args.voice, speed=args.speed, lang=args.lang)
sf.write(args.out, samples, sample_rate)
