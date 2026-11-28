"""Build a reproducible XPI and the Zotero update feed in dist/."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent
manifest = json.loads((root / "manifest.json").read_text())
settings = manifest["applications"]["zotero"]
dist = root / "dist"
dist.mkdir(exist_ok=True)
package = dist / ("PaperBridge-" + manifest["version"] + ".xpi")
with ZipFile(package, "w") as archive:
    for name in ("manifest.json", "bootstrap.js", "bilingual.js", "LICENSE", *manifest["icons"].values()):
        info = ZipInfo(name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, (root / name).read_bytes(), compress_type=ZIP_DEFLATED)
update = {
    "version": manifest["version"],
    "update_link": settings["update_url"].rsplit("/", 1)[0] + "/" + package.name,
    "update_hash": "sha256:" + hashlib.sha256(package.read_bytes()).hexdigest(),
    "applications": {"zotero": {key: settings[key] for key in ("strict_min_version", "strict_max_version")}},
}
feed = {"addons": {settings["id"]: {"updates": [update]}}}
(dist / "updates.json").write_text(json.dumps(feed, indent=2) + "\n")
