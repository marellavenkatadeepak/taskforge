import base64
import csv
import hashlib
import io
import json
import statistics
import time
from collections import Counter


def run(kind, p, attempt):
    text = p.get("text", "")
    if kind == "text":
        words = text.casefold().split()
        return dict(
            words=len(words), characters=len(text), common=Counter(words).most_common(8)
        )
    if kind == "csv":
        rows = csv.reader(io.StringIO(text), strict=True)
        head = next(rows)
        if not head or len(head) > 100:
            raise ValueError("Invalid header")
        count = 0
        for row in rows:
            if len(row) != len(head):
                raise ValueError("Uneven CSV row")
            count += 1
        return dict(columns=head, rows=count)
    if kind == "json":
        return dict(canonical=json.dumps(p["data"], sort_keys=True, ensure_ascii=False))
    if kind == "aggregate":
        values = p["values"]
        return dict(total=sum(values), mean=statistics.mean(values), count=len(values))
    if kind == "batch":
        return [sum(p["values"][i : i + 10]) for i in range(0, len(p["values"]), 10)]
    if kind == "checksum":
        return dict(
            sha256=hashlib.sha256(
                base64.b64decode(p["file"], validate=True)
            ).hexdigest()
        )
    if kind == "report":
        return dict(
            markdown="# Summary\n\n"
            + str(len(text.split()))
            + " words across "
            + str(len(text.splitlines()))
            + " lines."
        )
    if kind == "pdf":
        from reportlab.pdfgen.canvas import Canvas

        buf = io.BytesIO()
        canvas = Canvas(buf)
        for i, line in enumerate(text.splitlines()[:500]):
            if i and i % 45 == 0:
                canvas.showPage()
            canvas.drawString(40, 790 - i % 45 * 16, line[:90])
        canvas.save()
        return dict(pdf=base64.b64encode(buf.getvalue()).decode())
    if kind == "thumbnail":
        from PIL import Image

        im = Image.open(
            io.BytesIO(base64.b64decode(p["file"], validate=True)),
            formats=["JPEG", "PNG"],
        )
        if im.width * im.height > 4000000:
            raise ValueError("Too many pixels")
        im.thumbnail((128, 128))
        buf = io.BytesIO()
        im.save(buf, "PNG")
        return dict(png=base64.b64encode(buf.getvalue()).decode())
    if kind == "demo":
        time.sleep(min(10, max(0, float(p.get("seconds", 0)))))
        if attempt <= int(p.get("fail", 0)):
            raise ValueError("Controlled failure")
        return {"ok": True}
    raise ValueError("Unknown handler")
