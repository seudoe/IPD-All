"""Tests for the paper-eval tools. Run from paper-eval/ with the vectoriser venv:  ..\\vectoriser\\.venv\\Scripts\\python -m pytest tests -q"""

import json
import math

import numpy as np
import pytest

from common.metrics import bootstrap_ci, classification_at, cohen_kappa, holm, ndcg_at_k, precision_at_k, wilson
from ranking.analyze import combine, per_cv_scores, read_labels, report
from ranking.arms import bm25_scores, build_arms, rrf_ranking, top_k
from ranking.demo_synthetic import make_world, simulate_annotator
from ranking.make_pool import build_pool, write_study
from screening.emscad_adapter import pseudo_company, stipend_from_salary, to_record


# ── metrics ────────────────────────────────────────────────────────────────

def test_wilson_matches_known_value():
    lo, hi = wilson(0, 50)                    # the paper's "0 of 50": upper limit below 7.1%
    assert lo == 0.0 and hi == pytest.approx(0.0713, abs=1e-3)
    assert wilson(0, 0) == (0.0, 0.0)


def test_precision_and_ndcg():
    assert precision_at_k([1, 0, 1, 0, 0], 5) == pytest.approx(0.4)
    assert precision_at_k([1, 1], 5) == pytest.approx(0.4)            # missing ranks count as misses
    judged = [1, 1, 0, 0]
    assert ndcg_at_k([1, 1, 0], 3, judged) == pytest.approx(1.0)      # perfect order
    assert ndcg_at_k([0, 1, 1], 3, judged) < 1.0
    assert ndcg_at_k([0, 0], 2, [0, 0]) == 0.0                         # nothing relevant in the pool


def test_kappa():
    assert cohen_kappa([1, 0, 1, 0], [1, 0, 1, 0]) == 1.0
    assert cohen_kappa([1, 1, 0, 0], [0, 0, 1, 1]) == -1.0
    assert cohen_kappa([1, 1, 1], [1, 1, 1]) == 1.0                    # single label: defined as full agreement
    with pytest.raises(ValueError):
        cohen_kappa([1], [1, 0])


def test_holm_is_monotone_and_capped():
    adj = holm({"a": 0.01, "b": 0.04, "c": 0.5})
    assert adj["a"] == pytest.approx(0.03) and adj["b"] == pytest.approx(0.08) and adj["c"] == pytest.approx(0.5)
    assert all(v <= 1.0 for v in holm({"x": 0.9, "y": 0.8}).values())


def test_bootstrap_interval_contains_the_mean():
    vals = [0.2, 0.4, 0.6, 0.8, 0.5, 0.3]
    lo, hi = bootstrap_ci(vals, n_boot=2000)
    assert lo <= np.mean(vals) <= hi


def test_classification_at_counts():
    m = classification_at([1, 1, 0, 0], [80, 40, 60, 10], 50)
    assert (m["tp"], m["fn"], m["fp"], m["tn"]) == (1, 1, 1, 1)
    assert m["recall"] == 0.5 and m["specificity"] == 0.5


# ── ranking arms ───────────────────────────────────────────────────────────

def test_top_k_is_deterministic_on_ties():
    assert top_k(np.array([0.5, 0.5, 0.9]), 2) == [2, 0]


def test_lexical_only_ignores_bert_and_semantic_only_ignores_tfidf():
    rng = np.random.default_rng(0)
    tfidf, bert = rng.random((30, 10)), rng.random((30, 8))
    q_t, q_b = rng.random(10), rng.random(8)
    base = build_arms(q_t, q_b, tfidf, bert, arms=("lexical", "semantic"))
    shifted = build_arms(q_t, q_b, tfidf, bert + 5 * rng.random((30, 8)), arms=("lexical", "semantic"))
    assert base["lexical"] == shifted["lexical"]
    assert base["semantic"] != shifted["semantic"]


def test_bm25_prefers_the_matching_document():
    docs = ["python machine learning intern", "accounting invoices ledger", "marketing social media"]
    assert int(np.argmax(bm25_scores("python machine learning", docs))) == 0


def test_rrf_prefers_items_ranked_high_in_both_lists():
    a, b = np.array([0.9, 0.8, 0.1]), np.array([0.7, 0.9, 0.2])
    assert rrf_ranking([a, b], 2)[0] in (0, 1) and 2 not in rrf_ranking([a, b], 2)


def test_unknown_arm_is_an_error():
    with pytest.raises(ValueError):
        build_arms(np.ones(3), np.ones(3), np.ones((2, 3)), np.ones((2, 3)), arms=("nope",))


# ── full study round trip ─────────────────────────────────────────────────

def test_pool_is_blinded_complete_and_reproducible(tmp_path):
    listings, cvs, _, _ = make_world(120, 6, seed=3)
    pool = build_pool(listings, cvs, ["lexical", "semantic", "hybrid", "bm25", "rrf"], k=10, seed=5, tune_fraction=0.34)
    again = build_pool(listings, cvs, ["lexical", "semantic", "hybrid", "bm25", "rrf"], k=10, seed=5, tune_fraction=0.34)
    assert pool == again
    for entry in pool.values():
        pooled = set(entry["items"].values())
        assert pooled == {l for ranking in entry["arms"].values() for l in ranking}      # nothing missing, nothing extra
        assert all(len(r) == 10 for r in entry["arms"].values())
    assert {e["set"] for e in pool.values()} == {"tune", "test"}
    write_study(tmp_path, pool, listings, cvs)
    sheet = (tmp_path / "annotation_sheet.csv").read_text(encoding="utf-8")
    assert "lexical" not in sheet and "hybrid" not in sheet                                # no method labels leak


def test_end_to_end_report(tmp_path):
    listings, cvs, lt, ct = make_world(200, 12, seed=1)
    pool = build_pool(listings, cvs, ["lexical", "semantic", "hybrid"], k=10, seed=1)
    a, b = simulate_annotator(pool, lt, ct, 0.05, 1), simulate_annotator(pool, lt, ct, 0.05, 2)
    text = report(json.loads(json.dumps(pool)), a, b)
    assert "Cohen's kappa" in text and "Holm" in text and "hybrid" in text
    scores = per_cv_scores(pool, combine(a, b, "strict"), "all")
    assert set(scores) == {"lexical", "semantic", "hybrid"} and len(scores["hybrid"]["P@10"]) == 12


def test_read_labels_rejects_blank_cells(tmp_path):
    path = tmp_path / "a.csv"
    path.write_text("cv_id,item,listing_text,relevant\ncv01,1,x,\n", encoding="utf-8")
    with pytest.raises(ValueError):
        read_labels(str(path))


def test_sheets_must_cover_the_same_items():
    with pytest.raises(ValueError):
        combine({("cv01", "1"): 1}, {("cv01", "2"): 1}, "strict")


# ── HNSW benchmark ─────────────────────────────────────────────────────────

def test_hnsw_benchmark_small():
    pytest.importorskip("hnswlib")
    from hnsw.bench_hnsw import bench, clustered_vectors

    data, queries = clustered_vectors(300, 32, 0), clustered_vectors(20, 32, 1)
    result = bench(data, queries, 5, [200], M=16, ef_construction=100, seed=0)
    assert result["rows"][0]["recall"] > 0.95                                              # wide search on a tiny set is near-exact


# ── EMSCAD adapter ─────────────────────────────────────────────────────────

def test_adapter_maps_fields():
    rec = to_record({"job_id": 7, "title": "Agent", "location": "US, NY, New York", "salary_range": "20000-28000",
                     "company_profile": "We hire.", "description": "Do things.", "requirements": "None", "benefits": "Free",
                     "telecommuting": 1}, 0)
    assert rec["_id"] == "emscad-7" and rec["location"] == "New York" and rec["isRemote"] is True
    assert rec["stipend"] == 24000.0 and rec["applyLink"] is None and "Requirements: None" in rec["description"]


def test_salary_and_company_edge_cases():
    assert stipend_from_salary("0-0") is None and stipend_from_salary("") is None and stipend_from_salary("nan") is None
    assert stipend_from_salary("1,000-3,000") == 2000.0
    assert pseudo_company("same", 1) == pseudo_company("SAME", 2)         # identical profiles share a company
    assert pseudo_company("", 1) != pseudo_company("", 2)                  # no profile: each posting alone
    assert math.isfinite(stipend_from_salary("50000") or 0)
