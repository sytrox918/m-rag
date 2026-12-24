import pymupdf
from ingestion.pdf.figures import figure_batches
from ingestion.common.batches import asset_path, batch


class PDFParser:
    def batches(self, path, doc_id, name, start=0):
        with pymupdf.open(path) as doc:
            if doc.needs_pass:
                raise ValueError("Unlock the password-protected PDF before importing.")
            for index in range(start, len(doc)):
                page = doc[index]
                text = page.get_text(sort=True)
                area = max(page.rect.get_area(), 1)
                images = page.get_image_info()
                visual = (len(text.strip()) < 24 or
                          any(pymupdf.Rect(im["bbox"]).get_area() / area > .025 for im in images)
                          or len(page.get_drawings()) >= 4)
                paths = []
                if visual and (images or text.strip() or page.get_contents()):
                    target = asset_path(doc_id, index)
                    scale = min(2, 1440 / max(page.rect.width, page.rect.height, 1))
                    page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False).save(
                        str(target), jpg_quality=86)
                    paths.append(target)
                parsed = batch(doc_id, name, "pdf", text, paths, page=index + 1)
                for figure in figure_batches(page, doc_id, name):
                    parsed.units.extend(figure.units)
                    parsed.assets.extend(figure.assets)
                yield index + 1, len(doc), parsed
                if index % 20 == 19:
                    pymupdf.TOOLS.store_shrink(50)
