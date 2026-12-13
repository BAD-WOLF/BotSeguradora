"""Fotos de exemplo dos serviços (para o vídeo do plano Profissional). Desenhos simples, sem marca de ninguém.

Uso: python3 fotos.py <pasta de saída>
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

FONT = next((p for p in ['/usr/share/fonts/opentype/inter/Inter-Bold.otf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'] if Path(p).exists()), None)

FOTOS = [
    ('corte', 'Corte', (15, 118, 110), (20, 184, 166)),
    ('barba', 'Barba', (30, 41, 59), (71, 85, 105)),
    ('combo', 'Corte + barba', (124, 45, 18), (234, 88, 12)),
]

for name, label, a, b in FOTOS:
    w, h = 900, 600
    img = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)))
    # cadeira de barbeiro estilizada
    d.rounded_rectangle([330, 170, 570, 330], 40, fill=(255, 255, 255, 0), outline=(255, 255, 255), width=10)
    d.rectangle([300, 330, 600, 380], fill=(255, 255, 255))
    d.rectangle([440, 380, 460, 470], fill=(255, 255, 255))
    d.rounded_rectangle([370, 470, 530, 490], 8, fill=(255, 255, 255))
    font = ImageFont.truetype(FONT, 64) if FONT else ImageFont.load_default()
    tw = d.textlength(label, font=font)
    d.text(((w - tw) / 2, 510), label, fill=(255, 255, 255), font=font)
    img.save(OUT / f'{name}.jpg', quality=88)
