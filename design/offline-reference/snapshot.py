"""Record the reviewed offline V2 files. CI checks the digest without rewriting it."""
import hashlib
import json
from pathlib import Path


def main():
    root = Path(__file__).resolve().parent
    files = [
        {"path": p.relative_to(root).as_posix(), "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
        for p in sorted((root / "site").rglob("*"), key=lambda p: p.parts)
        if p.is_file()
    ]
    digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    manifest = {"snapshotSha256": digest, "files": files}
    (root / "snapshot.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
