"""Package a committed tree; same flat ZIP + SHA256SUMS format as Phase 38."""
import hashlib
import io
from pathlib import Path
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
commit = subprocess.check_output(
    ["git", "rev-parse", sys.argv[1] if len(sys.argv) > 1 else "HEAD"], cwd=root, text=True
).strip()
archive = subprocess.check_output(["git", "archive", "--format=zip", commit], cwd=root)
out = root / "release" / f"puso-local-release-phase38_1-{commit[:7]}.zip"
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(io.BytesIO(archive)) as source:
    files = {n: source.read(n) for n in source.namelist() if not n.endswith("/")}
    timestamp = source.infolist()[0].date_time
    attributes = {info.filename: info.external_attr for info in source.infolist()}
files["SOURCE_COMMIT"] = (commit + "\n").encode()
files["SHA256SUMS"] = "".join(
    f"{hashlib.sha256(data).hexdigest()} *./{name}\n" for name, data in sorted(files.items())
).encode()
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as target:
    for name, data in sorted(files.items()):
        info = zipfile.ZipInfo(name, timestamp)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = attributes.get(name, 0o100644 << 16)
        target.writestr(info, data, compresslevel=9)
digest = hashlib.sha256(out.read_bytes()).hexdigest()
out.with_suffix(".zip.sha256").write_text(f"{digest} *{out.name}\n", encoding="utf-8")
print(f"commit={commit}\npackage={out}\nsha256={digest}")
