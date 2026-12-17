"""Generate the 1024x1024 app icon (warm gradient + white bowl with steam)."""
import math
from PIL import Image, ImageDraw

SIZE = 1024
SS = 2  # supersampling
S = SIZE * SS


def main():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # vertical warm gradient
    grad = Image.new("RGB", (1, S))
    gd = ImageDraw.Draw(grad)
    top, bottom = (255, 176, 84), (255, 92, 52)
    for y in range(S):
        t = y / (S - 1)
        gd.point((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    grad = grad.resize((S, S))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=230 * SS, fill=255)
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    white = (255, 255, 255, 255)

    # Bowl: flat top with a semicircular bottom (center 512,570 radius 270).
    cx, cy, r = 512, 568, 272
    bowl = [(cx - r, cy), (cx + r, cy)]
    for i in range(61):
        a = math.pi * i / 60  # 0 -> pi, right to left through the bottom
        bowl.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon([(x * SS, y * SS) for x, y in bowl], fill=white)

    # Steam: three wavy vertical strokes with round ends.
    for idx, (sx, top_y, bot_y) in enumerate(
        [(378, 445, 190), (512, 415, 140), (646, 445, 190)]
    ):
        radius = 20 * SS
        n = 160
        for i in range(n + 1):
            t = i / n
            y = bot_y + (top_y - bot_y) * t
            x = sx + 26 * math.sin(t * math.pi * 1.6 + (0.4 if idx == 1 else 0.0))
            px, py = x * SS, y * SS
            d.ellipse([px - radius, py - radius, px + radius, py + radius], fill=white)

    out = img.resize((SIZE, SIZE), Image.LANCZOS)
    out.save("icons/app-icon.png")
    print("saved app-icon.png")


if __name__ == "__main__":
    main()
