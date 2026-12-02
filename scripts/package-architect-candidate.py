"""Build and verify the private review distribution from a clean source worktree."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TOOLS = [
    "scripts/build-private-suite.py", "scripts/build-candidate.py",
    "scripts/build-player-native.mjs", "scripts/stage-documents.mjs",
    "scripts/package-candidate.py", "tools/export-clean.py",
    "sources/card-studio/build_cardstudio.py",
    "sources/card-studio/cardstudio-bundle/client-template.js",
    "scripts/package-architect-candidate.py", "BUILD-MAP.json",
]
ROOT_FILES = [
    "package.json", "cordis.patch.yml", "dsh-compatibility.json", "README.md",
    "LICENSE", "COPYRIGHT", "LICENSE-SCOPE.md", "THIRD-PARTY-NOTICES.md",
    "THIRD-PARTY-LICENSES.json", "SOURCE-AVAILABILITY.md", "release-source.json",
    "docs/STORY-ARCHITECT-V1.zh-TW.md", "docs/RELEASE-1.8.0.zh-TW.md",
]
def digest(data):
    return hashlib.sha256(data).hexdigest()

def materialize(staging):
    mapping = json.loads((ROOT / "BUILD-MAP.json").read_text("utf-8"))["runtime"]
    names = set(ROOT_FILES + TOOLS)
    for row in mapping:
        names.update((row["source"], row["path"]))
    for folder, extensions in {
        "isolated/web": {".html", ".css", ".mjs"},
        "sources/card-studio/cardstudio-bundle/lib": {".js"},
        "licenses": {".txt", ".md"},
    }.items():
        for file in (ROOT / folder).rglob("*"):
            if file.is_file() and file.suffix in extensions:
                names.add(file.relative_to(ROOT).as_posix())
    # These compile-time modules are not necessarily installed as separate modules.
    names.update(("plugin/native-client-source.mjs", "plugin/native-frame-source.mjs",
                  "plugin/player-native-bridge.mjs", "isolated/web/notifications.mjs"))
    entries = []
    for name in sorted(names):
        path = ROOT / name
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(ROOT):
            raise ValueError("Invalid reviewed build input " + name)
        if any(part in {"private-context", ".git", "node_modules", ".env"} for part in path.relative_to(ROOT).parts):
            raise ValueError("Non-product material in package inputs")
        data = path.read_bytes()
        dest = staging / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        entries.append({"path": name, "bytes": len(data), "sha256": digest(data)})
    version = json.loads((ROOT / "package.json").read_text("utf-8"))["version"]
    (staging / "EXPORT-MANIFEST.json").write_text(json.dumps({"schemaVersion": 1,
        "version": version, "files": entries}, indent=2) + "\n", encoding="utf-8")

def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("--output", required=True, type=Path)
    output = parser.parse_args().output.resolve()
    if output.exists() or output.is_relative_to(ROOT) or ROOT.is_relative_to(output):
        raise ValueError("Use a new, separate output path")
    output.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="scean-private-candidate-") as temp:
        work = Path(temp)
        projection = work / "projection"
        materialize(projection)
        # Compile only the captured inputs. Comparing against the live working tree
        # would race independent edits and could package mismatched generated files.
        subprocess.run([sys.executable, str(projection / "scripts/build-private-suite.py"),
                        "--stage=build-suite-source-pin"], cwd=projection, check=True)
        manifest_path = projection / "EXPORT-MANIFEST.json"
        manifest = json.loads(manifest_path.read_text("utf-8"))
        for entry in manifest["files"]:
            compiled = (projection / entry["path"]).read_bytes()
            entry.update(bytes=len(compiled), sha256=digest(compiled))
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        clean = work / "source"
        archive = output / "corresponding-source.zip"
        subprocess.run([sys.executable, str(ROOT / "tools/export-clean.py"), "--source", str(projection),
                        "--output", str(clean), "--zip", str(archive)], check=True)
        # A missing source input or stale compiled client must fail before distribution.
        subprocess.run([sys.executable, str(clean / "scripts/build-private-suite.py"),
                        "--stage=build-suite-source-check"], cwd=clean, check=True)
        mapping = json.loads((clean / "BUILD-MAP.json").read_text("utf-8"))["runtime"]
        for row in mapping:
            if (projection / row["path"]).read_bytes() != (clean / row["path"]).read_bytes():
                raise RuntimeError("Clean rebuild differs: " + row["path"])
        packed = work / "packed"
        subprocess.run([sys.executable, str(ROOT / "scripts/package-candidate.py"),
                        "--source", str(projection), "--output", str(packed)], check=True)
        for file in packed.iterdir():
            shutil.copyfile(file, output / file.name)
        sums = [digest(file.read_bytes()) + "  " + file.name for file in sorted(output.iterdir())]
        (output / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
