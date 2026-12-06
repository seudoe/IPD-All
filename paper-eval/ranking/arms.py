"""
The ranking arms of the study. Every arm scores ALL listings exhaustively, so the comparison isolates the fusion
choice (lexical, semantic, hybrid, BM25, reciprocal rank fusion) from HNSW's approximation error.

Deployed scoring (vectoriser/recommender.py) is 0.4 * TF-IDF cosine + 0.6 * BERT cosine. It also adds small location
nudges (city, state, remote) that Eq. 3 of the paper does not mention; they are left out here on purpose.
"""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence

import numpy as np

ALPHA = 0.4          # weight of the lexical (TF-IDF) term, as in the paper
RRF_K = 60           # standard constant from Cormack et al. (2009)


def _unit(m: np.ndarray) -> np.ndarray:
    m = np.asarray(m, dtype=np.float32)
    norm = np.linalg.norm(m, axis=-1, keepdims=True)
    return m / np.where(norm == 0, 1, norm)


def hybrid_scores(q_tfidf: np.ndarray, q_bert: np.ndarray, tfidf: np.ndarray, bert: np.ndarray, alpha: float) -> np.ndarray:
    """alpha * cos(tfidf) + (1 - alpha) * cos(bert) for every listing. alpha = 1 is lexical only, 0 is semantic only."""
    lexical = _unit(tfidf) @ _unit(q_tfidf)
    semantic = _unit(bert) @ _unit(q_bert)
    return alpha * lexical + (1 - alpha) * semantic


def bm25_scores(query: str, docs: Sequence[str], k1: float = 1.5, b: float = 0.75) -> np.ndarray:
    """Okapi BM25 of one query text against every document (plain unigram tokens, no stemming)."""
    from sklearn.feature_extraction.text import CountVectorizer

    vec = CountVectorizer(lowercase=True, token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9+#.]+\b")
    tf = vec.fit_transform(docs).tocsc().astype(np.float64)
    n_docs = tf.shape[0]
    doc_len = np.asarray(tf.sum(axis=1)).ravel()
    avg_len = max(doc_len.mean(), 1e-9)
    df = np.asarray((tf > 0).sum(axis=0)).ravel()
    idf = np.log(1 + (n_docs - df + 0.5) / (df + 0.5))
    vocab = vec.vocabulary_
    scores = np.zeros(n_docs)
    for term in set(vec.build_analyzer()(query)):
        col = vocab.get(term)
        if col is None:
            continue
        f = tf[:, col].toarray().ravel()
        scores += idf[col] * f * (k1 + 1) / (f + k1 * (1 - b + b * doc_len / avg_len))
    return scores


def top_k(scores: np.ndarray, k: int, min_score: Optional[float] = None) -> List[int]:
    """Indexes of the k best scores, best first; ties broken by index so runs repeat. Optionally drops scores under min_score."""
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))
    if min_score is not None:
        order = [i for i in order if scores[i] >= min_score]
    return order[:k]


def rrf_ranking(score_lists: Sequence[np.ndarray], k: int, rrf_k: int = RRF_K) -> List[int]:
    """Reciprocal rank fusion: sum of 1 / (rrf_k + rank) across the score lists."""
    fused = np.zeros(len(score_lists[0]))
    for scores in score_lists:
        for rank, idx in enumerate(top_k(scores, len(scores)), start=1):
            fused[idx] += 1.0 / (rrf_k + rank)
    return top_k(fused, k)


def build_arms(
    q_tfidf: np.ndarray, q_bert: np.ndarray, tfidf: np.ndarray, bert: np.ndarray,
    k: int = 10,
    arms: Sequence[str] = ("lexical", "semantic", "hybrid"),
    alpha: float = ALPHA,
    cv_text: Optional[str] = None,
    doc_texts: Optional[Sequence[str]] = None,
) -> Dict[str, List[int]]:
    """Top-k listing indexes for each requested arm. "bm25" needs cv_text and doc_texts; "rrf" fuses lexical and semantic."""
    lexical = hybrid_scores(q_tfidf, q_bert, tfidf, bert, 1.0)
    semantic = hybrid_scores(q_tfidf, q_bert, tfidf, bert, 0.0)
    out: Dict[str, List[int]] = {}
    for arm in arms:
        if arm == "lexical":
            out[arm] = top_k(lexical, k)
        elif arm == "semantic":
            out[arm] = top_k(semantic, k)
        elif arm == "hybrid":
            out[arm] = top_k(hybrid_scores(q_tfidf, q_bert, tfidf, bert, alpha), k)
        elif arm == "rrf":
            out[arm] = rrf_ranking([lexical, semantic], k)
        elif arm == "bm25":
            if cv_text is None or doc_texts is None:
                raise ValueError("the bm25 arm needs cv_text and doc_texts")
            out[arm] = top_k(bm25_scores(cv_text, doc_texts), k)
        elif arm.startswith("alpha="):
            out[arm] = top_k(hybrid_scores(q_tfidf, q_bert, tfidf, bert, float(arm.split("=")[1])), k)
        else:
            raise ValueError(f"unknown arm: {arm}")
    return out
