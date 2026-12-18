"""Shrinks docs/art: noisy in-game screenshots -> JPEG, banner -> JPEG. Sprites/cards stay PNG. Run after shots/cards scripts."""
import glob, os
from PIL import Image
for p in glob.glob(os.path.join(os.path.dirname(__file__), "../../docs/art/*.png")):
    n = os.path.basename(p)
    if n.startswith(("enemy-", "card-")): continue
    Image.open(p).convert("RGB").save(p[:-4] + ".jpg", quality=82, optimize=True, progressive=True)
    os.remove(p)
