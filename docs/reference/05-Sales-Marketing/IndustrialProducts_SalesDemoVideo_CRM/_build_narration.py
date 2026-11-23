"""Generate one narration WAV per scene into narration/, in the voice set by the
company voice template (Templates/Audio-templates/Male-speech.mp3).

1. Speak the script with a male en-IN voice:
   edge-tts "en-IN-PrabhatNeural" (needs internet), else Windows built-in "Ravi" (offline).
2. Match the template: measure the median voice pitch of the template and of the
   narration, and pitch-shift the narration to the template's pitch.
   (No voice cloning model is installed, so timbre is the TTS voice's own.)
3. Trim leading/trailing silence so the video stays under 3 minutes.
"""
import asyncio
import json
import os
import subprocess
import numpy as np
import imageio_ffmpeg
from scenes import SCENES

HERE = os.path.dirname(os.path.abspath(__file__))
AIOS = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))
TEMPLATE = os.path.join(AIOS, "Templates", "Audio-templates", "Male-speech.mp3")
OUT = os.path.join(HERE, "narration")
os.makedirs(OUT, exist_ok=True)
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SR = 44100


def ff(*args):
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", *args], check=True)


def pcm(path, sr=16000):
    raw = subprocess.run([FFMPEG, "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                         stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768, sr


def median_pitch(paths):
    """Median F0 (Hz) over voiced frames, by autocorrelation in the 60–300 Hz range."""
    f0s = []
    for p in paths:
        x, sr = pcm(p)
        win, hop = int(0.04 * sr), int(0.01 * sr)
        lo, hi = int(sr / 300), int(sr / 60)
        thr = 0.1 * np.max(np.abs(x))
        for i in range(0, len(x) - win, hop):
            f = x[i:i + win] - np.mean(x[i:i + win])
            if np.max(np.abs(f)) < thr:
                continue
            ac = np.correlate(f, f, "full")[win - 1:]
            if ac[0] <= 0:
                continue
            ac /= ac[0]
            lag = lo + int(np.argmax(ac[lo:hi]))
            if ac[lag] > 0.55:
                f0s.append(sr / lag)
    return float(np.median(f0s))


async def edge():
    import edge_tts
    for s in SCENES:
        mp3 = os.path.join(OUT, s["id"] + ".mp3")
        await edge_tts.Communicate(s["text"], "en-IN-PrabhatNeural", rate="+4%").save(mp3)
        ff("-i", mp3, "-ar", str(SR), "-ac", "2", os.path.join(OUT, s["id"] + ".wav"))
        os.remove(mp3)
        print("edge-tts:", s["id"])


try:
    asyncio.run(edge())
except Exception as e:  # network blocked / service refused
    print("edge-tts unavailable (", type(e).__name__, ") - using Windows en-IN male voice")
    for f in os.listdir(OUT):
        if f.endswith(".mp3"):
            os.remove(os.path.join(OUT, f))  # partial download from the failed attempt
    js = os.path.join(OUT, "_script.json")
    with open(js, "w", encoding="utf-8") as f:
        json.dump([{"id": s["id"], "text": s["text"]} for s in SCENES], f, ensure_ascii=False, indent=1)
    subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                    os.path.join(HERE, "_narrate_windows.ps1"), js, OUT, "Male"], check=True)
    os.remove(js)

wavs = [os.path.join(OUT, s["id"] + ".wav") for s in SCENES]
target = median_pitch([TEMPLATE])
current = median_pitch(wavs)
ratio = max(0.8, min(1.25, target / current))
print(f"template pitch {target:.0f} Hz, narration {current:.0f} Hz -> shift x{ratio:.3f}")

# Pitch-shift without changing speed (asetrate + atempo), gentle voice EQ, trim silence.
TRIM = ("silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-45dB,areverse")
chain = (f"asetrate={SR}*{ratio:.4f},aresample={SR},atempo={1 / ratio:.4f},"
         f"highpass=f=70,equalizer=f=180:t=q:w=1:g=2,{TRIM}")
for w in wavs:
    tmp = w.replace(".wav", "_tmp.wav")
    ff("-i", w, "-ar", str(SR), "-af", f"aresample={SR},{chain}", "-ac", "2", tmp)
    os.replace(tmp, w)
print(f"check: narration now {median_pitch(wavs):.0f} Hz (template {target:.0f} Hz)")
