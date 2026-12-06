"""
End-to-end rehearsal of the ranking study on made-up data, so the whole chain (pool, annotate, analyse) is known to
work before any real CV is used. Annotators are simulated: the truth is "same topic", each annotator flips a label with
probability --noise. The numbers it prints say NOTHING about iFind; they only show the pipeline runs.

  python -m ranking.demo_synthetic [--cvs 20] [--listings 400] [--out demo_out]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from ranking.analyze import combine, read_labels, report
from ranking.make_pool import build_pool, write_study


def make_world(n_listings: int, n_cvs: int, n_topics: int = 8, seed: int = 0):
    rng = np.random.default_rng(seed)
    vocab = [[f"skill{t}w{j}" for j in range(12)] for t in range(n_topics)]
    centres = rng.normal(size=(n_topics, 64))

    def vectors(topics, lex_noise):
        tfidf = np.abs(rng.normal(scale=lex_noise, size=(len(topics), 300))).astype(np.float32)
        for row, t in enumerate(topics):
            tfidf[row, t * 30:(t + 1) * 30] += rng.uniform(0.5, 1.5, size=30)
        bert = (centres[topics] + rng.normal(scale=2.2, size=(len(topics), 64))).astype(np.float32)
        return tfidf, bert

    def texts(topics, who):
        return [f"{who} {i} " + " ".join(rng.choice(vocab[t], size=6)) for i, t in enumerate(topics)]

    l_topics = rng.integers(0, n_topics, n_listings)
    c_topics = rng.integers(0, n_topics, n_cvs)
    lt, lb = vectors(l_topics, 1.1)
    ct, cb = vectors(c_topics, 1.1)
    listings = dict(ids=np.array([f"L{i:04d}" for i in range(n_listings)]), tfidf=lt, bert=lb, texts=np.array(texts(l_topics, "listing")))
    cvs = dict(ids=np.array([f"cv{i + 1:02d}" for i in range(n_cvs)]), tfidf=ct, bert=cb, texts=np.array(texts(c_topics, "cv")))
    return listings, cvs, dict(zip(listings["ids"], l_topics)), dict(zip(cvs["ids"], c_topics))


def simulate_annotator(pool, l_topics, c_topics, noise, seed):
    rng = np.random.default_rng(seed)
    labels = {}
    for cv_id, entry in pool.items():
        for n, listing_id in entry["items"].items():
            truth = int(l_topics[listing_id] == c_topics[cv_id])
            labels[(cv_id, n)] = truth if rng.random() > noise else 1 - truth
    return labels


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--cvs", type=int, default=20)
    p.add_argument("--listings", type=int, default=400)
    p.add_argument("--noise", type=float, default=0.1)
    p.add_argument("--out", default="demo_out")
    args = p.parse_args(argv)

    listings, cvs, l_topics, c_topics = make_world(args.listings, args.cvs)
    pool = build_pool(listings, cvs, ["lexical", "semantic", "hybrid", "rrf", "bm25"], k=10, seed=1, tune_fraction=0.3)
    write_study(Path(args.out), pool, listings, cvs)
    a = simulate_annotator(pool, l_topics, c_topics, args.noise, 11)
    b = simulate_annotator(pool, l_topics, c_topics, args.noise, 12)
    text = report(json.loads((Path(args.out) / "key.json").read_text()), a, b, only="test")
    (Path(args.out) / "report.md").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
