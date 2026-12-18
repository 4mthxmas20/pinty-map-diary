# Video presentation tools

Rebuilds the ~10-minute video presentation from `demo/video/scenes.js` (the
script and storyboard). The demo is recorded on the real app, with each
narration line starting together with its on-screen step.

| Step | Command | Output |
| --- | --- | --- |
| 1. Narration | `node -e 'console.log(JSON.stringify(require("./demo/video/scenes.js")))' > B/lines.json` then `KOKORO_MODEL=… KOKORO_VOICES=… python tools/video/tts.py B/lines.json B/audio af_heart` | one WAV per line + `durations.json` |
| 2. Screen | `BASE_URL=https://pinty-pied.vercel.app node tools/video/record.js B [sceneId…]` | `B/scenes/<id>/` frames and timing |
| 3. Video | `node tools/video/assemble.js B dist/video.mp4 [sceneId…]` | MP4 with burned-in subtitles + `.srt` |
| 4. Tidy up | `BASE_URL=… node tools/video/cleanup.js B` | deletes the place, entries and diary the recording created |
| 5. Storyboard | `node tools/video/storyboard.js B > demo/video/storyboard.md` | the table of shots and narration |

`B` is any scratch folder. Steps 2–3 accept scene ids to redo just part of the
video.

**Text-to-speech setup** (Python 3.10+):

```bash
python -m venv venv && venv/bin/pip install kokoro-onnx soundfile huggingface_hub numpy
venv/bin/python - <<'PY'
from huggingface_hub import hf_hub_download
import numpy as np
r = "onnx-community/Kokoro-82M-v1.0-ONNX"
print(hf_hub_download(r, "onnx/model.onnx", local_dir="hf"))     # → KOKORO_MODEL
v = {n: np.fromfile(hf_hub_download(r, f"voices/{n}.bin", local_dir="hf"), dtype=np.float32).reshape(-1, 1, 256)
     for n in ["af_heart", "af_bella", "bf_emma"]}
np.savez("voices.npz", **v)                                       # → KOKORO_VOICES
PY
```

Kokoro-82M is an open text-to-speech model (Apache-2.0). The video says on
its first slide that the voice is synthetic, and `ai-use.md` declares it.

**Recording needs** Playwright's Chromium (from `source/`), `ffmpeg` with
libass, and the Inter font. The seed accounts (`alice`, `bob`, `dave`) must
exist with the seed data; run step 4 after every recording on production.
