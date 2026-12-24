"""Locate PDF figures and cache bounded, page-coordinate renders."""
import re
from uuid import uuid4, uuid5, NAMESPACE_URL

import pymupdf

from ingestion.common.batches import asset_path, batch

CAPTION = re.compile(r"^\s*(?:fig(?:ure)?\.?|diagram|chart|plate)\s*\d+", re.I)


def regions(page):
    # PDF extraction uses unrotated coordinates. Render clips use display coordinates.
    bounds = page.rect * page.derotation_matrix
    boxes = [pymupdf.Rect(im["bbox"]) for im in page.get_image_info()]
    boxes.extend(page.cluster_drawings())
    captions = [(pymupdf.Rect(b[:4]), b[4].strip()) for b in page.get_text("blocks")
                if b[6] == 0 and CAPTION.match(b[4])]
    candidates = []
    for box in sorted(boxes, key=lambda rect: -rect.get_area()):
        box = box & bounds
        if box.width < 12 or box.height < 12 or box.get_area() > bounds.get_area() * .92:
            continue
        if any((box & rect).get_area() > .85 * box.get_area() for rect, _ in candidates):
            continue
        close = [(min(abs(cap.y0-box.y1), abs(box.y0-cap.y1)), cap, text)
                 for cap, text in captions if cap.x1 >= box.x0 and cap.x0 <= box.x1]
        near = min(close, key=lambda item: item[0], default=None)
        label = ""
        if near and near[0] < 48:
            box = box | near[1]
            label = near[2]
        candidates.append((box, label))
    for cap, label in captions:
        if not any(label == text for _, text in candidates):
            candidates.append((pymupdf.Rect(cap.x0-24, cap.y0-bounds.height*.32,
                                            cap.x1+24, cap.y1), label))
    candidates.sort(key=lambda item: (not bool(item[1]), -item[0].get_area()))
    return [(((box + (-12,-12,12,12)) & bounds) * page.rotation_matrix, label)
            for box, label in candidates[:8]]


def render(page, doc_id, box):
    key = (page.number, page.rotation, tuple(box), "pdf-detail-v1")
    path = asset_path(doc_id, repr(key))
    if not path.exists():
        scale = min(4, 1800 / max(box.width, box.height, 1))
        image = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=box, alpha=False)
        temp = path.with_name(uuid4().hex + ".jpg")
        image.save(str(temp), jpg_quality=91)
        temp.replace(path)
    return path


def figure_batches(page, doc_id, name):
    seen = set()
    for box, caption in regions(page):
        if tuple(box) in seen:
            continue
        seen.add(tuple(box))
        path = render(page, doc_id, box)
        part = batch(doc_id, name, "pdf", caption[:850], [path], page=page.number+1)
        unit = part.units[0]
        unit.id = uuid5(NAMESPACE_URL, path.stem + "/figure").hex
        unit.bbox = list(box)
        unit.metadata.update(figure=True, caption=caption[:850])
        yield part


def inspection_views(source, doc_id, number, query):
    with pymupdf.open(source) as pdf:
        page = pdf[number-1]
        yield render(page, doc_id, page.rect)
        target = re.search(r"(?:fig(?:ure)?\.?|diagram|chart)\s*(\d+)", query, re.I)
        figures = regions(page)
        if target:
            figures.sort(key=lambda item: not re.search(r"\b"+target[1]+r"\b", item[1]))
        boxes = [box for box, _ in figures[:2]]
        if not boxes:
            w, h = page.rect.width, page.rect.height
            boxes = [pymupdf.Rect(x*w,y*h,(x+.56)*w,(y+.56)*h)
                     for y in (0,.44) for x in (0,.44)]
        for box in sorted(boxes, key=lambda rect: -rect.get_area()):
            yield render(page, doc_id, box)
