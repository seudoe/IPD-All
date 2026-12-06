"""Metrics shared by the three experiments: Wilson intervals, ranking metrics, agreement, bootstrap and Holm correction."""

from __future__ import annotations

import math
from typing import Dict, List, Sequence, Tuple

import numpy as np


def wilson(successes: int, n: int, z: float = 1.96) -> Tuple[float, float]:
    """95% Wilson score interval for a proportion. (0, 0) when n is 0."""
    if n <= 0:
        return 0.0, 0.0
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def precision_at_k(rels: Sequence[int], k: int) -> float:
    """Share of the top k that are relevant. A list shorter than k counts the missing ranks as not relevant."""
    return sum(1 for r in list(rels)[:k] if r) / k


def dcg_at_k(rels: Sequence[float], k: int) -> float:
    return sum(r / math.log2(i + 2) for i, r in enumerate(list(rels)[:k]))


def ndcg_at_k(rels: Sequence[int], k: int, judged: Sequence[int]) -> float:
    """
    NDCG@k with binary relevance. `judged` holds the relevance of every pooled item for the same query, so the
    ideal ranking is "all the relevant pooled items first". Returns 0.0 when nothing in the pool is relevant.
    """
    ideal = dcg_at_k(sorted(judged, reverse=True), k)
    return dcg_at_k(rels, k) / ideal if ideal > 0 else 0.0


def cohen_kappa(a: Sequence[int], b: Sequence[int]) -> float:
    """Cohen's kappa for two raters over the same items. 1.0 when both always agree on a single label."""
    a, b = list(a), list(b)
    if len(a) != len(b) or not a:
        raise ValueError("raters must label the same, non-empty list of items")
    n = len(a)
    labels = sorted(set(a) | set(b))
    observed = sum(1 for x, y in zip(a, b) if x == y) / n
    expected = sum((a.count(c) / n) * (b.count(c) / n) for c in labels)
    if expected == 1.0:
        return 1.0
    return (observed - expected) / (1 - expected)


def bootstrap_ci(values: Sequence[float], n_boot: int = 10_000, seed: int = 0, level: float = 0.95) -> Tuple[float, float]:
    """Percentile bootstrap interval for the mean."""
    arr = np.asarray(list(values), dtype=float)
    if arr.size == 0:
        return float("nan"), float("nan")
    rng = np.random.default_rng(seed)
    means = arr[rng.integers(0, arr.size, size=(n_boot, arr.size))].mean(axis=1)
    lo, hi = np.percentile(means, [(1 - level) / 2 * 100, (1 + level) / 2 * 100])
    return float(lo), float(hi)


def holm(pvalues: Dict[str, float]) -> Dict[str, float]:
    """Holm-Bonferroni adjusted p-values, same keys."""
    items = sorted(pvalues.items(), key=lambda kv: kv[1])
    m = len(items)
    adjusted: Dict[str, float] = {}
    running = 0.0
    for rank, (key, p) in enumerate(items):
        running = max(running, min(1.0, (m - rank) * p))
        adjusted[key] = running
    return adjusted


def classification_at(y_true: Sequence[int], score: Sequence[float], threshold: float) -> Dict[str, float]:
    """Confusion-matrix metrics when `score >= threshold` means "flagged". Includes Wilson intervals for recall and specificity."""
    y = np.asarray(list(y_true), dtype=int)
    flagged = np.asarray(list(score), dtype=float) >= threshold
    tp = int(np.sum(flagged & (y == 1)))
    fn = int(np.sum(~flagged & (y == 1)))
    fp = int(np.sum(flagged & (y == 0)))
    tn = int(np.sum(~flagged & (y == 0)))
    recall = tp / (tp + fn) if tp + fn else 0.0
    specificity = tn / (tn + fp) if tn + fp else 0.0
    precision = tp / (tp + fp) if tp + fp else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    r_lo, r_hi = wilson(tp, tp + fn)
    s_lo, s_hi = wilson(tn, tn + fp)
    return {
        "threshold": threshold, "tp": tp, "fn": fn, "fp": fp, "tn": tn,
        "recall": recall, "recall_lo": r_lo, "recall_hi": r_hi,
        "specificity": specificity, "specificity_lo": s_lo, "specificity_hi": s_hi,
        "precision": precision, "f1": f1, "accuracy": (tp + tn) / max(1, len(y)),
        "flag_rate": float(flagged.mean()) if len(y) else 0.0,
    }
