"""Visual cards: Pillow render in fixture mode (live image model attempted first when a key exists)."""
import io
import textwrap

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BG, FG, MUTED, ACC = (15, 23, 42), (241, 245, 249), (148, 163, 184), (56, 189, 248)


def _font(size: int, bold=False):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf" % ("-Bold" if bold else ""),
              "/usr/share/fonts/dejavu/DejaVuSans%s.ttf" % ("-Bold" if bold else "")):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    try:
        return ImageFont.load_default(size=size)
    except Exception:
        return ImageFont.load_default()


def render(title: str, subtitle: str, rows: list[tuple[str, str]], footer: str) -> bytes:
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 14, H], fill=ACC)
    y = 48
    d.text((60, y), subtitle.upper(), font=_font(22, True), fill=ACC)
    y += 44
    for line in textwrap.wrap(title, 42)[:2]:
        d.text((60, y), line, font=_font(46, True), fill=FG)
        y += 58
    y += 16
    for k, v in rows[:4]:
        d.text((60, y), k, font=_font(22, True), fill=ACC)
        for line in textwrap.wrap(v, 80)[:2]:
            d.text((260, y), line, font=_font(22), fill=FG)
            y += 30
        y += 14
    d.text((60, H - 56), footer, font=_font(20), fill=MUTED)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()
