"""Assemble frames + narration + ambient bed into the final MP4 (H.264/AAC, 1080p30).
Uses the ffmpeg bundled with the imageio-ffmpeg Python package. Fails if > 180 s."""
import os
import re
import subprocess
import imageio_ffmpeg
from scenes import SCENES

HERE = os.path.dirname(os.path.abspath(__file__))
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
OUT = os.path.join(HERE, "IndustrialProducts_SalesDemoVideo_CRMWalkthrough.mp4")
BED = os.path.join(HERE, "bg_music.wav")
N = len(SCENES)
XFADE, LEAD_IN, TAIL, MIN_HOLD, MAX_TOTAL = 0.5, 0.35, 0.6, 4.0, 180.0


def duration(path):
    out = subprocess.run([FFMPEG, "-i", path], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True).stdout
    h, m, s = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", out).groups()
    return int(h) * 3600 + int(m) * 60 + float(s)


narr = [os.path.join(HERE, "narration", s["id"] + ".wav") for s in SCENES]
holds = [max(MIN_HOLD, LEAD_IN + duration(p) + TAIL) for p in narr]
total = sum(holds) + XFADE
print("holds:", [round(h, 1) for h in holds], "total:", round(total, 1), "s")
if total > MAX_TOTAL:
    raise SystemExit(f"Video would be {total:.1f}s - over the {MAX_TOTAL}s limit. Shorten the script.")

inputs = []
for i in range(N):
    inputs += ["-loop", "1", "-framerate", "30", "-t", f"{holds[i] + XFADE:.3f}",
               "-i", os.path.join(HERE, "video_frames", f"frame_{i + 1:02d}.png")]
vf, prev, off = [], "0:v", holds[0]
for i in range(1, N):
    lab = f"v{i}" if i < N - 1 else "vcat"
    vf.append(f"[{prev}][{i}:v]xfade=transition=fade:duration={XFADE}:offset={off:.3f}[{lab}]")
    prev, off = lab, off + holds[i]
vf.append("[vcat]fade=t=in:st=0:d=0.6,format=yuv420p[vout]")

for p in narr:
    inputs += ["-i", p]
inputs += ["-stream_loop", "-1", "-i", BED]
af, start = [], 0.0
for i in range(N):
    ms = int((start + LEAD_IN) * 1000)
    af.append(f"[{N + i}:a]adelay={ms}|{ms},volume=2.2[n{i}]")
    start += holds[i]
af.append("".join(f"[n{i}]" for i in range(N)) + f"amix=inputs={N}:duration=longest:normalize=0[narr]")
af.append(f"[{2 * N}:a]volume=0.12,atrim=0:{total:.3f},afade=t=out:st={total - 2.5:.3f}:d=2.5[bed]")
af.append("[narr][bed]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]")

cmd = [FFMPEG, "-y", "-loglevel", "error", *inputs,
       "-filter_complex", ";".join(vf + af),
       "-map", "[vout]", "-map", "[aout]", "-r", "30",
       "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-movflags", "+faststart",
       "-c:a", "aac", "-b:a", "160k", "-t", f"{total:.3f}", OUT]
subprocess.run(cmd, check=True)
print("wrote", OUT, f"({duration(OUT):.1f}s)")
