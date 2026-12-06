"""
Build the blinded annotation sheet for the ranking study.

For every CV it takes the top-k listings of each arm, pools them (an item that several arms return appears once),
shuffles the pool and numbers it, so annotators cannot tell which method produced which listing.

Inputs (.npz, built by export_vectors.py or by hand):
  listings.npz  ids [N], tfidf [N, d1], bert [N, d2], texts [N]  (texts = what an annotator reads: title, company, summary)
  cvs.npz       ids [M], tfidf [M, d1], bert [M, d2], texts [M]  (texts optional; needed for the bm25 arm and the CV files)

Outputs in --out:
  annotation_sheet.csv   cv_id, item, listing_text, relevant   <- copy it once per annotator and fill `relevant` with 1 or 0
  key.json               item -> listing id and each arm's ranking per CV. Do NOT give this to annotators.
  cvs/<cv_id>.txt        the CV text, for annotators to read

Usage:
  python -m ranking.make_pool --listings listings.npz --cvs cvs.npz --out study1 --arms lexical,semantic,hybrid,bm25,rrf
"""

from __future__ import annotations

import argparse
import csv
import json
import random
from pathlib import Path
from typing import Dict, List, Sequence

import numpy as np

from ranking.arms import build_arms


def load_npz(path: str) -> Dict[str, np.ndarray]:
    with np.load(path, allow_pickle=False) as z:
        return {k: z[k] for k in z.files}


def build_pool(listings: Dict[str, np.ndarray], cvs: Dict[str, np.ndarray], arms: Sequence[str], k: int, seed: int,
               tune_fraction: float = 0.0) -> Dict[str, dict]:
    """Returns {cv_id: {"set", "items": {n: listing_id}, "arms": {arm: [listing_id, ...]}}} with a seeded shuffle."""
    rng = random.Random(seed)
    cv_ids = [str(c) for c in cvs["ids"]]
    tune = set(rng.sample(cv_ids, round(len(cv_ids) * tune_fraction))) if tune_fraction > 0 else set()
    list_ids = [str(i) for i in listings["ids"]]
    doc_texts = [str(t) for t in listings["texts"]] if "texts" in listings else None
    cv_texts = [str(t) for t in cvs["texts"]] if "texts" in cvs else None

    out: Dict[str, dict] = {}
    for row, cv_id in enumerate(cv_ids):
        ranked = build_arms(cvs["tfidf"][row], cvs["bert"][row], listings["tfidf"], listings["bert"], k=k, arms=arms,
                            cv_text=cv_texts[row] if cv_texts else None, doc_texts=doc_texts)
        pooled: List[int] = sorted({i for idx in ranked.values() for i in idx})
        rng.shuffle(pooled)
        out[cv_id] = {
            "set": "tune" if cv_id in tune else "test",
            "items": {str(n): list_ids[i] for n, i in enumerate(pooled, start=1)},
            "arms": {arm: [list_ids[i] for i in idx] for arm, idx in ranked.items()},
        }
    return out


def write_study(out_dir: Path, pool: Dict[str, dict], listings: Dict[str, np.ndarray], cvs: Dict[str, np.ndarray]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    text_of = {str(i): str(t) for i, t in zip(listings["ids"], listings["texts"])} if "texts" in listings else {}
    with open(out_dir / "annotation_sheet.csv", "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(["cv_id", "item", "listing_text", "relevant"])
        for cv_id, entry in pool.items():
            for n, listing_id in entry["items"].items():
                writer.writerow([cv_id, n, text_of.get(listing_id, listing_id), ""])
    (out_dir / "key.json").write_text(json.dumps(pool, indent=1), encoding="utf-8")
    if "texts" in cvs:
        (out_dir / "cvs").mkdir(exist_ok=True)
        for cv_id, text in zip(cvs["ids"], cvs["texts"]):
            (out_dir / "cvs" / f"{cv_id}.txt").write_text(str(text), encoding="utf-8")


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--listings", required=True)
    p.add_argument("--cvs", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--arms", default="lexical,semantic,hybrid", help="comma list; also bm25, rrf, alpha=0.2 ...")
    p.add_argument("--k", type=int, default=10)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--tune-fraction", type=float, default=0.0, help="share of CVs reserved for choosing alpha (their results are not the headline)")
    args = p.parse_args(argv)

    listings, cvs = load_npz(args.listings), load_npz(args.cvs)
    pool = build_pool(listings, cvs, [a.strip() for a in args.arms.split(",") if a.strip()], args.k, args.seed, args.tune_fraction)
    write_study(Path(args.out), pool, listings, cvs)
    items = sum(len(e["items"]) for e in pool.values())
    print(f"{len(pool)} CVs, {items} items to judge ({items / max(1, len(pool)):.1f} per CV) -> {args.out}/annotation_sheet.csv")


if __name__ == "__main__":
    main()
