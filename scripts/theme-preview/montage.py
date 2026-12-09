"""Stitch screenshots into one contact sheet so a whole theme can be inspected at once."""
import sys
from PIL import Image, ImageDraw

out = sys.argv[1]
files = sys.argv[2:]
cols = min(4, len(files))
scale = 0.5
ims = [Image.open(f) for f in files]
w = int(ims[0].width * scale)
h = max(int(im.height * scale) for im in ims)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h), 'white')
draw = ImageDraw.Draw(sheet)
for i, im in enumerate(ims):
    im = im.resize((int(im.width * scale), int(im.height * scale)))
    x = (i % cols) * w
    y = (i // cols) * h
    sheet.paste(im, (x, y))
    draw.text((x + 6, y + 4), files[i].split('/')[-1].replace('.png', ''), fill='red')
sheet.save(out)
print(out, sheet.size)
