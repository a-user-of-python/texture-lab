#!/usr/bin/env python3
"""Bundle lab.js + Three.js into single TextureLab/game.html for the shell."""
import base64, pathlib
root = pathlib.Path(__file__).parent
three = (root / "three.min.js").read_bytes()
html = (root / "index.html").read_text()
b64 = base64.b64encode(three).decode()
html = html.replace('<script src="three.js"></script>',
    f'<script src="data:application/javascript;base64,{b64}"></script>')
html = html.replace("<!--MODULES-->",
    "<script>\n" + (root / "lab.js").read_text() + "\n</script>")
out = root.parent / "TextureLab" / "game.html"
out.write_text(html)
print(out, len(html))
