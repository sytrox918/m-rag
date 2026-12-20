"""Read one slide at a time, respecting presentation order and relationships."""
import posixpath
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from PIL import Image, UnidentifiedImageError
from ingestion.common.batches import asset_path, batch


def relationships(archive, part):
    folder, name = posixpath.split(part)
    file = posixpath.join(folder, "_rels", name + ".rels")
    if file not in archive.NameToInfo:
        return {}
    result = {}
    for item in ET.fromstring(archive.read(file)):
        if item.get("TargetMode") != "External":
            path = posixpath.normpath(posixpath.join(folder, item.get("Target"))).lstrip("/")
            result[item.get("Id")] = (item.get("Type").split("/")[-1], path)
    return result


class PPTXParser:
    def batches(self, path, doc_id, name, start=0):
        with ZipFile(path) as archive:
            main = "ppt/presentation.xml"
            rels = relationships(archive, main)
            ids = ET.fromstring(archive.read(main)).findall("./{*}sldIdLst/{*}sldId")
            for index in range(start, len(ids)):
                rid = next(v for k, v in ids[index].attrib.items() if k.endswith("}id"))
                part = rels[rid][1]
                root = ET.fromstring(archive.read(part))
                lines = ["".join(t.text or "" for t in p.iterfind(".//{*}t"))
                         for p in root.iterfind(".//{*}p")]
                paths = []
                for kind, ref in relationships(archive, part).values():
                    if kind in ("chart", "notesSlide", "diagramData"):
                        xml = ET.fromstring(archive.read(ref))
                        lines.extend(e.text for e in xml.iter()
                                     if e.text and e.tag.split("}")[-1] in ("t", "v"))
                    if kind == "image":
                        try:
                            with archive.open(ref) as stream, Image.open(stream) as image:
                                if image.width * image.height < 16000:
                                    continue
                                image.thumbnail((1280, 1280))
                                target = asset_path(doc_id, f"{index}-{len(paths)}")
                                image.convert("RGB").save(target, quality=86)
                                paths.append(target)
                        except UnidentifiedImageError:
                            continue  # Unsupported vector art, e.g. WMF.
                yield index + 1, len(ids), batch(doc_id, name, "pptx", "\n".join(lines),
                                                  paths, slide=index + 1)
