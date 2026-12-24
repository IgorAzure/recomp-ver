import json
import os
import re
import urllib.request

CATALOGUE_URL = (
    "https://raw.githubusercontent.com/StarkillerVv/switch-ports-daily/main/CATALOGUE.md"
)
OUT_PATH = os.path.join("romfs", "games.json")

GH_LINK_RE = re.compile(
    r"\[([^\]]+)\]\((https://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+))[^\)]*\)"
)


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def fetch_text(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "recomp-ver-catalog-updater"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="replace")


def main() -> None:
    md = fetch_text(CATALOGUE_URL)
    seen_repos = set()
    games = []

    for line in md.splitlines():
        line = line.strip()
        if not line.startswith("|"):
            continue

        cols = [c.strip() for c in line.strip("|").split("|")]
        if len(cols) < 2:
            continue

        game_name = cols[0]
        # Skip header and separator rows
        if not game_name or game_name.startswith("-") or game_name.lower() in {"game", "title"}:
            continue

        links = GH_LINK_RE.findall(line)
        if not links:
            continue

        for label, _url, owner_repo in links:
            repo_key = owner_repo.lower()
            if repo_key in seen_repos:
                continue
            seen_repos.add(repo_key)

            repo_name = owner_repo.split("/")[1]
            is_additional = "additional" in label.lower()
            display_name = f"{game_name} ({repo_name})" if is_additional else game_name

            games.append(
                {
                    "id": slugify(repo_name),
                    "name": display_name,
                    "repoUrl": f"https://github.com/{owner_repo}",
                    "nroPath": f"sdmc:/switch/{repo_name}/{repo_name}.nro",
                }
            )

    games.sort(key=lambda g: g["name"].lower())

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(games, f, indent=2)
        f.write("\n")

    print(f"Wrote {len(games)} entries to {OUT_PATH}")


if __name__ == "__main__":
    main()
