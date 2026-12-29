"""Build the standalone source ZIP from the clean, committed tree with Python 3.10+."""
import argparse
import hashlib
import io
import json
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def snapshot(commit):
    # Git supplies the original bytes even on a Windows checkout with CRLF conversion.
    data = git("archive", "--format=tar", commit)
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
        for entry in archive:
            if entry.isdir():
                continue
            path = PurePosixPath(entry.name)
            if (not entry.isfile() or path.is_absolute() or ".." in path.parts or
                    path.parts[0] in {"output", "tmp", "node_modules", ".git"} or
                    path.name in {".env", "gensets.json", "selector.js", "generator.js"} or
                    entry.name.startswith("docs/internal/") or path.suffix in {".log", ".zip", ".bundle"}):
                raise ValueError(f"Unexpected release entry {entry.name!r}")
            files[entry.name] = archive.extractfile(entry).read()
    return files


def package(destination):
    if Path(git("rev-parse", "--show-toplevel").decode().strip()).resolve() != ROOT:
        raise ValueError("Run in the standalone repository")
    if destination == ROOT or ROOT in destination.parents:
        raise ValueError("Use a destination outside the repository")
    if git("status", "--porcelain", "--untracked-files=normal"):
        raise ValueError("Use a clean checkout of the intended release commit")
    commit = git("rev-parse", "HEAD").decode().strip()
    files = snapshot(commit)
    package_info = json.loads(files["package.json"])
    version = package_info["version"]
    if package_info["name"] != "loadcalc" or not re.fullmatch(r"\d+\.\d+\.\d+(?:-[\w.-]+)?", version):
        raise ValueError("Invalid package or version")
    if package_info["license"] != "MIT" or files["LICENSE"] != files["dist/LICENSE.txt"]:
        raise ValueError("Check the MIT notices")
    if files["THIRD_PARTY.md"] != files["dist/THIRD_PARTY.txt"]:
        raise ValueError("Check the third-party notices")
    if f"## {version} " not in files["CHANGELOG.md"].decode():
        raise ValueError("Changelog needs a versioned heading")
    destination.mkdir(parents=True, exist_ok=True)
    target = destination / f"LoadCalc-{version}.zip"
    manifest = target.with_suffix(".manifest.json")
    sums = target.with_suffix(".sha256")
    if any(p.exists() for p in (target, manifest, sums)):
        raise FileExistsError("Choose a new output directory for this version")
    # Stored entries avoid byte differences between zlib releases.
    with zipfile.ZipFile(target, "x") as archive:
        for name in sorted(files):
            entry = zipfile.ZipInfo(f"LoadCalc-{version}/{name}", (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, files[name])
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    record = {
        "version": version, "commit": commit, "archive": target.name, "sha256": digest,
        "files": {name: hashlib.sha256(data).hexdigest() for name, data in sorted(files.items())},
    }
    with manifest.open("x", encoding="utf8", newline="\n") as handle:
        handle.write(json.dumps(record, indent=2) + "\n")
    with sums.open("x", encoding="ascii", newline="\n") as handle:
        handle.write(f"{digest}  {target.name}\n")
    print(f"{commit}  {digest}  {target.name}  {len(files)} files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="New output location outside the checkout")
    package(parser.parse_args().destination.resolve())
