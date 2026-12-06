"""
HNSW against exhaustive search: Recall@k and pure search time, with database time excluded by construction
(vectors are already in memory). Index settings follow the paper (M = 16, efConstruction = 200, cosine) and the sweep
covers query widths ef = 10 ... 200.

Two ways to get vectors:
  --vectors listings.npy      your real listing embeddings, shape [N, d] (e.g. the `bert` array from listings.npz)
  (default) synthetic         clustered unit vectors of dimension --dim; sizes come from --sizes

Synthetic geometry is not real embedding geometry, so treat the synthetic sizes as a scaling illustration (where does
HNSW start to beat a matrix product?) and the --vectors run as the recall numbers for the paper.

Usage:
  python -m hnsw.bench_hnsw --sizes 624,10000,100000 --queries 200 --out hnsw_results.md
  python -m hnsw.bench_hnsw --vectors data/bert.npy --queries 100 --out hnsw_real.md
Timing is one query at a time, like the production recommender, on the machine you run it on; record the CPU in the paper.
"""

from __future__ import annotations

import argparse
import platform
import time
from typing import Dict, List, Sequence

import numpy as np


def clustered_vectors(n: int, dim: int, seed: int, n_clusters: int = 50) -> np.ndarray:
    rng = np.random.default_rng(seed)
    centres = rng.normal(size=(n_clusters, dim)).astype(np.float32)
    pts = centres[rng.integers(0, n_clusters, n)] + 0.7 * rng.normal(size=(n, dim)).astype(np.float32)
    return _unit(pts)


def _unit(m: np.ndarray) -> np.ndarray:
    m = np.asarray(m, dtype=np.float32)
    return m / np.where((n := np.linalg.norm(m, axis=1, keepdims=True)) == 0, 1, n)


def exact_top_k(data: np.ndarray, q: np.ndarray, k: int) -> np.ndarray:
    sims = data @ q
    idx = np.argpartition(-sims, min(k, len(sims) - 1))[:k]
    return idx[np.argsort(-sims[idx])]


def percentile_ms(samples: Sequence[float], q: float) -> float:
    return float(np.percentile(np.asarray(samples) * 1000, q))


def bench(data: np.ndarray, queries: np.ndarray, k: int, efs: Sequence[int], M: int, ef_construction: int, seed: int) -> Dict:
    import hnswlib

    n, dim = data.shape
    k = min(k, n)
    t0 = time.perf_counter()
    index = hnswlib.Index(space="cosine", dim=dim)
    index.init_index(max_elements=n, M=M, ef_construction=ef_construction, random_seed=seed)
    index.add_items(data, np.arange(n))
    build_s = time.perf_counter() - t0

    truth, exact_times = [], []
    for q in queries:
        t = time.perf_counter()
        truth.append(set(exact_top_k(data, q, k).tolist()))
        exact_times.append(time.perf_counter() - t)

    rows = []
    for ef in efs:
        index.set_ef(max(ef, k))
        found, times = [], []
        for q in queries:
            t = time.perf_counter()
            labels, _ = index.knn_query(q, k=k)
            times.append(time.perf_counter() - t)
            found.append(set(labels[0].tolist()))
        recall = float(np.mean([len(f & t) / k for f, t in zip(found, truth)]))
        rows.append({"ef": ef, "recall": recall, "mean_ms": float(np.mean(times) * 1000), "p95_ms": percentile_ms(times, 95)})
    return {
        "n": n, "dim": dim, "k": k, "build_s": build_s,
        "exact_mean_ms": float(np.mean(exact_times) * 1000), "exact_p95_ms": percentile_ms(exact_times, 95), "rows": rows,
    }


def to_markdown(results: List[Dict], meta: str) -> str:
    out = [f"# HNSW vs exhaustive search", "", meta, ""]
    for r in results:
        out += [f"## N = {r['n']:,} vectors, dim {r['dim']}, k = {r['k']}", "",
                f"Exhaustive (one matrix product per query): mean {r['exact_mean_ms']:.3f} ms, p95 {r['exact_p95_ms']:.3f} ms. Index build {r['build_s']:.2f} s.", "",
                "| ef | Recall@k | HNSW mean ms | HNSW p95 ms | Speed-up vs exhaustive (mean) |", "|---|---|---|---|---|"]
        for row in r["rows"]:
            out.append(f"| {row['ef']} | {row['recall']:.3f} | {row['mean_ms']:.3f} | {row['p95_ms']:.3f} | {r['exact_mean_ms'] / row['mean_ms']:.2f}x |")
        out.append("")
    return "\n".join(out)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--vectors", help=".npy file [N, d] of real embeddings")
    p.add_argument("--sizes", default="624,10000,100000", help="synthetic collection sizes (1000000 needs about 3 GB of RAM)")
    p.add_argument("--dim", type=int, default=768)
    p.add_argument("--queries", type=int, default=200)
    p.add_argument("--k", type=int, default=10)
    p.add_argument("--ef", default="10,20,50,100,200")
    p.add_argument("--M", type=int, default=16)
    p.add_argument("--ef-construction", type=int, default=200)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--out")
    args = p.parse_args(argv)
    efs = [int(x) for x in args.ef.split(",")]

    results = []
    if args.vectors:
        data = _unit(np.load(args.vectors))
        rng = np.random.default_rng(args.seed)
        picks = rng.choice(len(data), size=min(args.queries, len(data)), replace=False)
        queries = data[picks]   # queries are listings themselves; the nearest hit is the listing itself, so ask for k + 1 to be fair
        results.append(bench(data, queries, args.k + 1, efs, args.M, args.ef_construction, args.seed))
        meta = f"Real vectors from {args.vectors}. Queries are {len(picks)} listings sampled from the collection (the query itself is among the k + 1 results for both methods)."
    else:
        for n in (int(s) for s in args.sizes.split(",")):
            data = clustered_vectors(n, args.dim, args.seed)
            queries = clustered_vectors(args.queries, args.dim, args.seed + 1)
            results.append(bench(data, queries, args.k, efs, args.M, args.ef_construction, args.seed))
        meta = "Synthetic clustered unit vectors; a scaling illustration, not real embedding geometry."
    meta += f" Machine: {platform.processor() or platform.machine()}, {platform.platform()}. M = {args.M}, efConstruction = {args.ef_construction}, cosine."
    text = to_markdown(results, meta)
    print(text)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text)


if __name__ == "__main__":
    main()
