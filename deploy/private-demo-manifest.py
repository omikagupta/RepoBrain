"""Print approved snapshot metadata from the backend container's loopback API."""

import json
import re
import sys
from urllib.request import ProxyHandler, build_opener
from uuid import UUID


def manifest(snapshot_ids: list[str]) -> dict[str, list[dict[str, str]]]:
    ids = [str(UUID(value)) for value in snapshot_ids]
    if not 1 <= len(ids) <= 30 or len(set(ids)) != len(ids):
        raise ValueError("Expected one to 30 unique snapshot IDs")
    opener = build_opener(ProxyHandler({}))
    snapshots = []
    for snapshot_id in ids:
        with opener.open(
            f"http://127.0.0.1:8000/api/v1/ingestions/{snapshot_id}", timeout=5
        ) as response:
            status = json.load(response)
        with opener.open(
            f"http://127.0.0.1:8000/api/v1/snapshots/{snapshot_id}/readiness",
            timeout=5,
        ) as response:
            ready = json.load(response)
        keys = ("snapshot_id", "repository", "commit_sha")
        entry = {key: status[key] for key in keys}
        if (
            status["state"] != "completed"
            or entry["snapshot_id"] != snapshot_id
            or not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", entry["repository"])
            or not re.fullmatch(r"[0-9a-f]{40}", entry["commit_sha"])
            or any(ready[key] != entry[key] for key in keys)
            or not ready["graph_analyzed"]
            or not ready["lexical_version"]
        ):
            raise ValueError("Snapshot is incomplete or missing graph or lexical data")
        snapshots.append(entry)
    return {"snapshots": snapshots}


if __name__ == "__main__":
    try:
        print(json.dumps(manifest(sys.argv[1:])))
    except (OSError, ValueError, KeyError, TypeError):
        sys.exit("Could not verify the approved demo snapshots.")
