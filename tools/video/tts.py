"""Narration for the video: one WAV per line of demo/video/scenes.js.

Usage: node -e 'console.log(JSON.stringify(require("./demo/video/scenes.js")))' > lines.json
       python tts.py lines.json OUT_DIR [voice]
Needs: pip install kokoro-onnx soundfile, plus the Kokoro-82M ONNX model and a
voices .npz (see tools/video/README.md). Writes OUT_DIR/<scene>-<n>.wav and
OUT_DIR/durations.json. Lines whose text and voice did not change are reused.
"""
import hashlib, json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

scenes = json.load(open(sys.argv[1]))
out = sys.argv[2]
voice = sys.argv[3] if len(sys.argv) > 3 else os.environ.get('VOICE', 'af_heart')
speed = float(os.environ.get('SPEED', '1.0'))
os.makedirs(out, exist_ok=True)
k = Kokoro(os.environ['KOKORO_MODEL'], os.environ['KOKORO_VOICES'])
lang = 'en-gb' if voice.startswith('b') else 'en-us'
durations = {}
for scene in scenes:
    for i, line in enumerate(scene['lines']):
        name = f"{scene['id']}-{i}"
        key = hashlib.sha1(f"{voice}|{speed}|{line['say']}".encode()).hexdigest()[:12]
        wav, tag = os.path.join(out, name + '.wav'), os.path.join(out, name + '.key')
        if not (os.path.exists(wav) and os.path.exists(tag) and open(tag).read() == key):
            audio, sr = k.create(line['say'], voice=voice, speed=speed, lang=lang)
            sf.write(wav, audio, sr)
            open(tag, 'w').write(key)
            print('made', name)
        info = sf.info(wav)
        durations[name] = round(info.frames / info.samplerate, 3)
json.dump(durations, open(os.path.join(out, 'durations.json'), 'w'), indent=1)
print('total speech', round(sum(durations.values()), 1), 's')
