"""
Build data/cvs.npz for the ranking study from a folder of resume PDFs (instead of reading users from MongoDB).

  python -m ranking.encode_pdfs --pdf-dir ..\\..\\Resume-Numbers --out data

For each PDF: text via pdftotext, personal details redacted (emails, phone numbers, links, and the name line when the
first line looks like a name), then encoded with the vectoriser's OWN functions (the same TF-IDF vectoriser, skill boost and
MPNet model the production /encode-resume endpoint uses), so CV vectors live in the same space as the listing vectors
already in the database. The vectors are computed from the redacted text, i.e. from what the annotators will read.

CVs are renamed cv01, cv02, ... in random order; cv_mapping.private.json (cvNN -> file name) must stay private.
Nothing touches the database. Needs the vectoriser venv (sentence-transformers, scikit-learn) and `pdftotext` on PATH.

Limit to state in the paper: production feeds /encode-resume with parsed resume JSON when available; this uses the raw PDF text
(the endpoint's plain-text mode), so CV vectors can differ slightly from what a signed-in student would get.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
URL = re.compile(r"(?:https?://|www\.)\S+|(?:linkedin|github)\.com/\S+", re.I)
PHONE = re.compile(r"(?<!\w)(?:\+?\d[\d\s().-]{8,}\d)(?!\w)")


def pdf_text(path: Path) -> str:
    out = subprocess.run(["pdftotext", "-enc", "UTF-8", str(path), "-"], capture_output=True, text=True, encoding="utf-8", errors="replace", check=True)
    return out.stdout


SECTION_WORDS = {"education", "skills", "experience", "projects", "summary", "contact", "profile", "technical", "work", "objective",
                 "achievements", "certifications", "languages", "interests", "links", "awards", "internships", "courses", "resume", "curriculum"}


def redact(text: str, file_name: str = "") -> str:
    """Best effort only: emails, phones, links, name-like lines near the top, and name words taken from the file name.
    Skim the output before giving it to anyone; handles and unusual layouts can slip through."""
    text = EMAIL.sub("[EMAIL]", text)
    text = URL.sub("[LINK]", text)
    text = PHONE.sub("[PHONE]", text)
    lines = text.splitlines()
    seen = 0
    for i, line in enumerate(lines):
        if not line.strip():
            continue
        seen += 1
        if seen > 10:
            break
        words = line.split()
        if (1 <= len(words) <= 3 and all(w.isalpha() or "-" in w for w in words) and not any(ch.isdigit() for ch in line)
                and not any(w.lower() in SECTION_WORDS for w in words) and "[" not in line and (len(words) > 1 or seen <= 3)):
            lines[i] = "[NAME]"
    text = "\n".join(lines)
    for token in re.split(r"[^A-Za-z]+", Path(file_name).stem):
        if len(token) >= 4 and token.lower() not in {"resume", "final", "copy", "template", "version"}:
            text = re.sub(re.escape(token), "[NAME]", text, flags=re.I)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pdf-dir", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--vectoriser-root", default=str(Path(__file__).resolve().parents[2] / "vectoriser"))
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--min-chars", type=int, default=300, help="skip PDFs with less text than this (scanned images)")
    args = p.parse_args(argv)

    out = Path(args.out).resolve()
    pdfs = sorted(Path(args.pdf_dir).resolve().glob("*.pdf"))
    root = Path(args.vectoriser_root).resolve()
    out.mkdir(parents=True, exist_ok=True)

    texts, kept, skipped = [], [], []
    for pdf in pdfs:
        t = redact(pdf_text(pdf), pdf.name)
        if len(t) < args.min_chars:
            skipped.append(pdf.name)
            continue
        kept.append(pdf)
        texts.append(t)
    order = list(range(len(kept)))
    random.Random(args.seed).shuffle(order)

    sys.path.insert(0, str(root))
    os.chdir(root)                                  # the vectoriser loads its pickles and JSON by relative path
    from task1_module import load_vectorizer, tfidf_transform, flatten
    from task2_module import bert_transform, load_bert_model
    from task3_internship_profiles_module import boost_tfidf_vector

    tfidf = load_vectorizer(os.getenv("TFIDF_PATH", "task1-tfidf_vectorizer.pkl"))
    bert = load_bert_model(os.getenv("BERT_PATH", "sentence-transformers/all-mpnet-base-v2"))
    clusters = json.loads(Path("skill_clusters.json").read_text())
    s2c = json.loads(Path("skill_to_category.json").read_text())

    ids, tf_rows, bert_rows, out_texts, mapping = [], [], [], [], {}
    for n, i in enumerate(order, start=1):
        cv_id = f"cv{n:02d}"
        text = texts[i]
        base = tfidf_transform(text, tfidf, mode="text")
        boosted = boost_tfidf_vector(base_vector=base, text=flatten(text, mode="text"), vectorizer=tfidf,
                                     skill_clusters=clusters, skill_to_category=s2c, boost_weight=0.15)
        ids.append(cv_id)
        tf_rows.append(np.asarray(boosted, dtype=np.float32))
        bert_rows.append(np.asarray(bert_transform(text, bert, mode="text"), dtype=np.float32))
        out_texts.append(text)
        mapping[cv_id] = kept[i].name

    np.savez(out / "cvs.npz", ids=np.array(ids), tfidf=np.array(tf_rows), bert=np.array(bert_rows), texts=np.array(out_texts))
    (out / "cv_mapping.private.json").write_text(json.dumps(mapping, indent=1), encoding="utf-8")
    print(f"{len(ids)} CVs encoded -> {out / 'cvs.npz'}; tfidf dim {len(tf_rows[0])}, bert dim {len(bert_rows[0])}")
    if skipped:
        print("skipped (too little text, probably scanned images):", ", ".join(skipped))


if __name__ == "__main__":
    main()
