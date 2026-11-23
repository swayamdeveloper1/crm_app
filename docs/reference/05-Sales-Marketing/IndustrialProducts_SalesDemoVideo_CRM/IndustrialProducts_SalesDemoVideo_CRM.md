# MaterialTrack CRM — Sales Demo Video

| Document Control | |
|---|---|
| Deliverable | IndustrialProducts_SalesDemoVideo_CRMWalkthrough.mp4 |
| Version | 1.1 (male voice per `Templates/Audio-templates/Male-speech.mp3`) |
| Status | Draft |
| Date | 27 Oct 2026 |
| Created by | Anand (CRO) |
| Reviewed by | Murthy (CTO) |
| Approved by | Mukesh (CEO) |

**Video:** [IndustrialProducts_SalesDemoVideo_CRMWalkthrough.mp4](IndustrialProducts_SalesDemoVideo_CRMWalkthrough.mp4). It is 2 min 40 s, 1920×1080, 30 fps, H.264 + AAC, about 10 MB.
**Source:** the clickable prototype `../../02-Design/IndustrialProducts_Design_CRM-Screens.html` (fictional sample data).
**Industry:** Industrial Products (project-materials trader).

## Scenes (16)
Intro card → Dashboard (Daily, Monthly, Territory) → Account 360 → Contacts and buying roles → Project detail → Log visit → Follow-ups → Opportunity pipeline → Quotations → Complaints → Product interest → Competitor intel → Mobile field app → Closing card.
The narration text for each scene is in `scenes.py`.

## Voice
The voice template is `Templates/Audio-templates/Male-speech.mp3`.
- **Voice used:** the Windows built-in Indian-English male voice (Microsoft Ravi), at normal speed. The neural male voice (edge-tts `en-IN-PrabhatNeural`) returned HTTP 403 from this machine. `_build_narration.py` tries it first and falls back to Ravi automatically.
- **Matched to the template:** `_build_narration.py` measures the template's median pitch (about 115 Hz) and shifts the narration to it (128 Hz → 116 Hz) without changing speed. It also adds light voice EQ.
- **Limit:** pitch and register match, but it is not a clone of the template speaker's voice, because no voice-cloning model is installed. A true clone would need a local cloning model (for example XTTS), which means a large download.

## Rebuild
```bash
python _capture_screens.py && python _build_narration.py && python _build_frames.py && python _build_video.py
```
`_build_video.py` stops if the video would exceed 180 s.

## Review notes
- Scene 15 says the app has **offline mode**, as the brief requires. Recent RS/SOW policy treats offline as a Phase 2 option, so confirm scope before showing this to a client.
- The "MaterialTrack" name is a placeholder.
