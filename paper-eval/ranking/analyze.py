"""
Score the ranking study from two annotators' filled sheets.

Reports, per arm: Precision@5, Precision@10 and NDCG@10 (mean over CVs, bootstrap 95% interval), Cohen's kappa
between the annotators, and paired Wilcoxon signed-rank tests between every pair of arms with Holm correction.
A listing counts as relevant when BOTH annotators marked it (strict) or when EITHER did (lenient); both are reported,
because the choice is a judgement call and readers should see it does not flip the story.

Usage:
  python -m ranking.analyze --key study1/key.json --a study1/annotations_A.csv --b study1/annotations_B.csv --only test
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
from typing import Dict, List, Tuple

import numpy as np

from common.metrics import bootstrap_ci, cohen_kappa, holm, ndcg_at_k, precision_at_k

METRICS = ("P@5", "P@10", "NDCG@10")


def read_labels(path: str) -> Dict[Tuple[str, str], int]:
    """{(cv_id, item): 0 or 1}. An empty cell is an error: the sheet must be fully filled in."""
    labels: Dict[Tuple[str, str], int] = {}
    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            value = (row.get("relevant") or "").strip()
            if value not in ("0", "1"):
                raise ValueError(f"{path}: cv {row['cv_id']} item {row['item']} has relevant={value!r}; use 1 or 0")
            labels[(row["cv_id"], row["item"])] = int(value)
    return labels


def combine(a: Dict, b: Dict, mode: str) -> Dict[Tuple[str, str], int]:
    if set(a) != set(b):
        raise ValueError("the two sheets do not cover the same items")
    join = (lambda x, y: x and y) if mode == "strict" else (lambda x, y: x or y)
    return {key: int(join(a[key], b[key])) for key in a}


def per_cv_scores(key: dict, relevance: Dict[Tuple[str, str], int], only: str) -> Dict[str, Dict[str, List[float]]]:
    """{arm: {metric: [value per CV]}} with CVs in a fixed order."""
    arms = sorted({arm for e in key.values() for arm in e["arms"]})
    out = {arm: {m: [] for m in METRICS} for arm in arms}
    for cv_id in sorted(key):
        entry = key[cv_id]
        if only != "all" and entry["set"] != only:
            continue
        by_listing = {listing: relevance[(cv_id, n)] for n, listing in entry["items"].items()}
        judged = list(by_listing.values())
        for arm in arms:
            rels = [by_listing[listing] for listing in entry["arms"][arm]]
            out[arm]["P@5"].append(precision_at_k(rels, 5))
            out[arm]["P@10"].append(precision_at_k(rels, 10))
            out[arm]["NDCG@10"].append(ndcg_at_k(rels, 10, judged))
    return out


def wilcoxon_p(x: List[float], y: List[float]) -> float:
    from scipy.stats import wilcoxon

    diffs = np.asarray(x) - np.asarray(y)
    if not np.any(diffs):
        return 1.0
    return float(wilcoxon(x, y, zero_method="wilcox").pvalue)


def report(key: dict, labels_a: Dict, labels_b: Dict, only: str = "all") -> str:
    kappa = cohen_kappa([labels_a[k] for k in sorted(labels_a)], [labels_b[k] for k in sorted(labels_a)])
    lines = [f"# Ranking study results ({only} CVs)", "", f"Cohen's kappa between the two annotators: **{kappa:.3f}** over {len(labels_a)} judgements.", ""]
    for mode in ("strict", "lenient"):
        scores = per_cv_scores(key, combine(labels_a, labels_b, mode), only)
        arms = list(scores)
        n_cv = len(next(iter(scores.values()))["P@5"])
        lines += [f"## Relevant = {'both annotators agree' if mode == 'strict' else 'either annotator'} ({n_cv} CVs)", "",
                  "| Arm | P@5 | P@10 | NDCG@10 |", "|---|---|---|---|"]
        for arm in arms:
            cells = []
            for m in METRICS:
                vals = scores[arm][m]
                lo, hi = bootstrap_ci(vals)
                cells.append(f"{np.mean(vals):.3f} [{lo:.3f}, {hi:.3f}]")
            lines.append(f"| {arm} | " + " | ".join(cells) + " |")
        lines += ["", "Paired Wilcoxon signed-rank, Holm-corrected within each metric (mean difference of the first arm minus the second):", "",
                  "| Pair | Metric | Mean diff | p (raw) | p (Holm) |", "|---|---|---|---|---|"]
        for m in METRICS:
            raw = {f"{a} vs {b}": wilcoxon_p(scores[a][m], scores[b][m]) for a, b in itertools.combinations(arms, 2)}
            adjusted = holm(raw)
            for pair, p in raw.items():
                a, b = pair.split(" vs ")
                diff = float(np.mean(scores[a][m]) - np.mean(scores[b][m]))
                lines.append(f"| {pair} | {m} | {diff:+.3f} | {p:.4f} | {adjusted[pair]:.4f} |")
        lines.append("")
    return "\n".join(lines)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--key", required=True)
    p.add_argument("--a", required=True, help="annotator A's filled sheet")
    p.add_argument("--b", required=True, help="annotator B's filled sheet")
    p.add_argument("--only", choices=["all", "tune", "test"], default="all")
    p.add_argument("--out", help="write the markdown report here as well")
    args = p.parse_args(argv)
    with open(args.key, encoding="utf-8") as fh:
        key = json.load(fh)
    text = report(key, read_labels(args.a), read_labels(args.b), args.only)
    print(text)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text)


if __name__ == "__main__":
    main()
