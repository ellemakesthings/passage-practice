"""Build evals/passages.json from OpenStax source repos on GitHub (CC BY 4.0).

Picks one book per repo, walks its collection in order, and keeps plain-prose
paragraphs (no math, figures, links or lists) between 550 and 1100 characters.
Takes N evenly spaced paragraphs per book so the set spans the whole book.

Run:  uv run --no-project python -I evals/tools/fetch_openstax.py
"""
import json
import re
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

PER_BOOK = 5
BOOKS = [
    # repo, collection file, subject
    ("osbooks-biology-bundle", "biology-2e.collection.xml", "Biology"),
    ("osbooks-psychology", "psychology-2e.collection.xml", "Psychology"),
    ("osbooks-us-history", "us-history.collection.xml", "U.S. History"),
    ("osbooks-chemistry-bundle", "chemistry-2e.collection.xml", "Chemistry"),
    ("osbooks-principles-economics-bundle", "principles-economics-3e.collection.xml", "Economics"),
    ("osbooks-astronomy", "astronomy-2e.collection.xml", "Astronomy"),
]
RAW = "https://raw.githubusercontent.com/openstax/{repo}/main/{path}"
NS = {"c": "http://cnx.rice.edu/cnxml", "col": "http://cnx.rice.edu/collxml",
      "md": "http://cnx.rice.edu/mdml"}
BAD_TAGS = {"m", "math", "link", "figure", "list", "footnote", "media", "image",
            "equation", "sub", "sup", "newline", "note", "table"}


def get(url: str) -> str:
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read().decode("utf-8")


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def para_text(el) -> str | None:
    for sub in el.iter():
        if sub is not el and local(sub.tag) in BAD_TAGS:
            return None
    text = "".join(el.itertext())
    text = re.sub(r"\s+", " ", text).strip()
    return text


def list_collections(repo: str) -> list[str]:
    for _ in range(3):
        out = subprocess.run(["gh", "api", f"repos/openstax/{repo}/contents/collections",
                              "--jq", ".[].name"], capture_output=True, text=True)
        if out.returncode == 0:
            return out.stdout.split()
    out = subprocess.run(["gh", "api", f"repos/openstax/{repo}/contents/collections",
                          "--jq", ".[].name"], capture_output=True, text=True, check=True)
    return out.stdout.split()


def main():
    passages = []
    for repo, coll, subject in BOOKS:
        names = list_collections(repo)
        if coll not in names:
            print(f"{repo}: {coll} not found, have {names}", file=sys.stderr)
            coll = names[0]
        cx = ET.fromstring(get(RAW.format(repo=repo, path=f"collections/{coll}")))
        book_title = cx.find(".//md:title", NS).text.strip()
        slug = cx.find(".//md:slug", NS)
        slug = slug.text.strip() if slug is not None else ""
        modules = [m.get("document") for m in cx.iter() if local(m.tag) == "module"]
        candidates = []
        for mid in modules[2:]:  # skip preface-ish front matter
            try:
                doc = ET.fromstring(get(RAW.format(repo=repo, path=f"modules/{mid}/index.cnxml")))
            except Exception as e:  # noqa: BLE001
                print(f"skip {mid}: {e}", file=sys.stderr)
                continue
            title_el = doc.find("c:title", NS)
            mtitle = title_el.text.strip() if title_el is not None and title_el.text else mid
            if re.search(r"review|summary|key terms|questions|introduction", mtitle, re.I):
                continue
            for p in doc.iter(f"{{{NS['c']}}}para"):
                t = para_text(p)
                if t and 550 <= len(t) <= 1100 and t[-1] in ".?!\"”":
                    candidates.append((mid, mtitle, t))
                    break  # one per module keeps variety
            if len(candidates) >= PER_BOOK * 6:
                break
        step = max(1, len(candidates) // PER_BOOK)
        picked = candidates[::step][:PER_BOOK]
        for i, (mid, mtitle, t) in enumerate(picked):
            passages.append({
                "id": f"{subject.lower().replace('.', '').replace(' ', '-')}-{i+1}",
                "subject": subject,
                "book": book_title,
                "section": mtitle,
                "module": mid,
                "source_url": f"https://github.com/openstax/{repo}/blob/main/modules/{mid}/index.cnxml",
                "book_url": f"https://openstax.org/details/books/{slug}" if slug else "",
                "license": "CC BY 4.0",
                "text": t,
            })
        print(f"{book_title}: {len(picked)} passages from {len(candidates)} candidates", file=sys.stderr)
    out = Path(__file__).resolve().parents[1] / "passages.json"
    out.write_text(json.dumps(passages, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {len(passages)} passages to {out}", file=sys.stderr)


if __name__ == "__main__":
    main()
