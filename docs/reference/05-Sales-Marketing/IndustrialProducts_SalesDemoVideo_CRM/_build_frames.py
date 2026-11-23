"""Compose 1920x1080 branded frames: Swayam top strip + browser-framed screenshot
+ caption band with progress dots. Intro/outro scenes are full title cards."""
import os
from PIL import Image, ImageDraw, ImageFont
from scenes import SCENES

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, "screens")
OUT = os.path.join(HERE, "video_frames")
os.makedirs(OUT, exist_ok=True)
AIOS = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))
LOGO_PATH = os.path.join(AIOS, "Templates", "SS Logo_RGB - Scale.png")

W, H = 1920, 1080
PRIMARY, PRIMARY_LIGHT, ACCENT = (0, 60, 82), (3, 112, 78), (254, 173, 6)
WHITE, MUTED = (255, 255, 255), (205, 222, 230)
TOP_H, BOTTOM_H, SIDE, GAP = 66, 96, 28, 10


def font(size, bold=False):
    for c in ([r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"] if bold
              else [r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"]):
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


LOGO_SRC = Image.open(LOGO_PATH).convert("RGBA")


def logo(h):
    return LOGO_SRC.resize((int(LOGO_SRC.width * h / LOGO_SRC.height), h), Image.LANCZOS)


def gradient():
    top = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / H
        top.putpixel((0, y), tuple(int(PRIMARY[i] + (PRIMARY_LIGHT[i] - PRIMARY[i]) * t) for i in range(3)))
    return top.resize((W, H))


def logo_chip(img, x, y, h):
    lg = logo(h)
    pad = max(6, h // 6)
    chip = Image.new("RGBA", (lg.width + pad * 2, lg.height + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(chip).rounded_rectangle([0, 0, chip.width, chip.height], radius=pad + 4, fill=(255, 255, 255, 240))
    chip.paste(lg, (pad, pad), lg)
    img.paste(chip, (x, y), chip)
    return chip.size


def centered(d, y, text, f, fill):
    w = d.textbbox((0, 0), text, font=f)[2]
    d.text(((W - w) / 2, y), text, font=f, fill=fill)


def browser_frame(path, max_w, max_h):
    shot = Image.open(path).convert("RGB")
    chrome = 30
    sc = min(max_w / shot.width, (max_h - chrome) / shot.height)
    tw, th = int(shot.width * sc), int(shot.height * sc)
    frame = Image.new("RGBA", (tw, th + chrome), (238, 243, 248, 255))
    mask = Image.new("L", frame.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, frame.width, frame.height], radius=12, fill=255)
    frame.putalpha(mask)
    d = ImageDraw.Draw(frame)
    for i, c in enumerate([(237, 106, 94), (245, 191, 79), (98, 197, 84)]):
        d.ellipse([14 + i * 18, chrome / 2 - 5, 24 + i * 18, chrome / 2 + 5], fill=c)
    d.rounded_rectangle([90, 6, min(tw - 20, 620), chrome - 6], radius=8, fill=WHITE)
    d.text((104, 7), "materialtrack.app", font=font(14), fill=(91, 101, 119))
    frame.paste(shot.resize((tw, th), Image.LANCZOS), (0, chrome))
    return frame


def screen_frame(idx, total, s):
    img = gradient()
    top, bottom = TOP_H + GAP, H - BOTTOM_H - GAP
    fr = browser_frame(os.path.join(SHOTS, s["id"] + ".png"), W - SIDE * 2, bottom - top)
    img.paste(fr, ((W - fr.width) // 2, top + (bottom - top - fr.height) // 2), fr)
    d = ImageDraw.Draw(img)
    # top strip
    d.rectangle([0, 0, W, TOP_H], fill=PRIMARY)
    cw, _ = logo_chip(img, 18, 10, 34)
    d.text((18 + cw + 14, 10), "MaterialTrack CRM", font=font(22, True), fill=ACCENT)
    d.text((18 + cw + 14, 36), "Product demo · Project-materials trading", font=font(16), fill=WHITE)
    kick = f"{idx} / {total}"
    kw = d.textbbox((0, 0), kick, font=font(22, True))[2]
    d.rounded_rectangle([W - kw - 60, 15, W - 24, 51], radius=18, fill=ACCENT)
    d.text((W - kw - 42, 18), kick, font=font(22, True), fill=PRIMARY)
    # bottom band
    by = H - BOTTOM_H
    d.rectangle([0, by, W, H], fill=PRIMARY)
    d.text((28, by + 10), s["title"], font=font(33, True), fill=WHITE)
    d.text((28, by + 52), s["caption"], font=font(20), fill=MUTED)
    gap = 18
    x0 = W - 28 - (total - 1) * gap
    for i in range(total):
        r = 6 if i == idx - 1 else 4
        d.ellipse([x0 + i * gap - r, by + 48 - r, x0 + i * gap + r, by + 48 + r],
                  fill=ACCENT if i == idx - 1 else (110, 145, 158))
    return img


def card_frame(s):
    img = gradient()
    d = ImageDraw.Draw(img)
    # soft accent glow, as in swayam.css hero
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(420, 0, -12):
        gd.ellipse([W - 260 - r, 120 - r, W - 260 + r, 120 + r], fill=(254, 173, 6, int(28 * (1 - r / 420))))
    img.paste(glow, (0, 0), glow)
    d = ImageDraw.Draw(img)
    lg = logo(120)
    cw, ch = lg.width + 40, lg.height + 40
    logo_chip(img, (W - cw) // 2, 190, 120)
    y = 190 + ch + 60
    centered(d, y, s["title"], font(76, True), WHITE)
    centered(d, y + 110, s["caption"], font(34), ACCENT)
    for i, line in enumerate(s.get("card_lines", [])):
        centered(d, y + 190 + i * 52, line, font(28), MUTED)
    d.rectangle([W / 2 - 60, y + 165, W / 2 + 60, y + 169], fill=ACCENT)
    centered(d, H - 70, "Sample data shown · Swayam Solutions", font(20), (160, 190, 200))
    return img


for i, s in enumerate(SCENES, start=1):
    img = card_frame(s) if s["kind"] == "card" else screen_frame(i, len(SCENES), s)
    p = os.path.join(OUT, f"frame_{i:02d}.png")
    img.save(p)
    print("wrote", p)
