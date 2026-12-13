"""Windows release check. Verify all linked examples before activating a build."""
import hashlib
import http.client
import json
from pathlib import Path
import threading

import colossus as app


def check():
    files, held = app.shelf_files()
    scenes = json.loads(files["/field-scenes.json"][0])
    if not scenes:
        raise ValueError("No installed example index")
    listings = json.loads(files["/field-archive.json"][0])
    if any(not row["id"] or not row["name"] for row in listings):
        raise ValueError("Invalid Black Archive listing")
    print(f"Mounted {len(listings)} archive listings, {len(held)} local originals on hold.")
    with app.LocalServer(("127.0.0.1", 0), app.Preview) as server:
        server.shelf, server.held = files, held
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            seen = set()
            for i, scene in enumerate(scenes):
                if not files[f"/field-scene-{i}.png"][0].is_file():
                    raise ValueError("Example render missing")
                for p in scene["layout"]["field"]["items"]:
                    key = p["asset"].removeprefix("sha256-")
                    if key in seen:
                        continue
                    path = files[f"/field-source/{key}.stl"][0]
                    with path.open("rb") as source:
                        if key in held or hashlib.file_digest(source, "sha256").hexdigest() != key:
                            raise ValueError("Original missing, changed or held")
                    seen.add(key)
            for path in ["/", "/src/battlefield/index.html", "/src/foundry/index.html",
                         "/src/field/index.html", "/src/field/linked/index.html", "/field-scenes.json"]:
                conn = http.client.HTTPConnection(*server.server_address, timeout=10)
                conn.request("GET", path, headers={"Sec-Fetch-Site": "same-origin"})
                reply = conn.getresponse()
                if reply.status != 200 or not reply.read():
                    raise ValueError("Missing desktop route: " + path)
                conn.close()
            print(f"Verified {len(scenes)} examples and {len(seen)} exact source links.")
        finally:
            server.shutdown()


if __name__ == "__main__":
    check()
