"""
Evaluate the scam_detector engine on EMSCAD (17,880 postings, 4.8% fraudulent), with an ablation and a baseline.

  python -m screening.emscad_eval --csv fake_job_postings.csv --out emscad_results [--configs full,rules_only,anomaly_only,core11]

Configurations (all scored by the SAME current code; freeze the commit and write it in the paper):
  full          the engine as configured in scam_detector/config.py
  rules_only    rules weight 1, anomaly weight 0
  anomaly_only  rules weight 0, anomaly weight 1
  core11        the 7 rules added after the paper's Table 3 switched off (weight 0), everything else unchanged

The engine is unsupervised, so every row is scored; metrics are reported on all rows and on the held-out 30% split that the
TF-IDF + logistic-regression baseline was NOT trained on. Rows are scored in shuffled batches (--batch-size) because the
engine's peer-group, duplicate and anomaly features are computed per batch; batch composition therefore matters a little, and
the seed fixes it. Scores go to <out>/scores_<config>.csv, so metrics can be recomputed without re-running (--from-scores).

Run from paper-eval/ with the internScraper venv (the engine's dependencies). Check `git status` in internScraper afterwards.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable, Dict, List

import numpy as np
import pandas as pd

from common.metrics import classification_at
from screening.emscad_adapter import to_record

ADDED_RULES = [
    "guaranteed_outcome_claim", "external_form_handoff", "training_program_disguised_as_internship",
    "zero_shot_semantic_scam_signal", "young_domain_age", "similar_to_confirmed_scam", "ngo_fundraising_stipend_network",
]
THRESHOLDS = (30.0, 50.0, 60.0, 70.0)


def _set_blend(rules: float, anomaly: float) -> Callable:
    def mutate(cfg):
        cfg.blend_weights.rules_weight, cfg.blend_weights.anomaly_weight = rules, anomaly
    return mutate


def _core11(cfg):
    for name in ADDED_RULES:
        setattr(cfg.rule_weights, name, 0.0)


CONFIGS: Dict[str, Callable] = {
    "full": lambda cfg: None,
    "rules_only": _set_blend(1.0, 0.0),
    "anomaly_only": _set_blend(0.0, 1.0),
    "core11": _core11,
}


def load_emscad(path: str, limit: int | None, seed: int) -> pd.DataFrame:
    df = pd.read_csv(path)
    missing = {"title", "description", "fraudulent"} - set(df.columns)
    if missing:
        raise SystemExit(f"{path} does not look like EMSCAD; missing columns {sorted(missing)}")
    df = df.dropna(subset=["fraudulent"]).copy()
    df["fraudulent"] = df["fraudulent"].astype(int)
    if limit:
        from sklearn.model_selection import train_test_split
        df, _ = train_test_split(df, train_size=min(limit, len(df)), stratify=df["fraudulent"], random_state=seed)
    from sklearn.model_selection import train_test_split
    train_idx, test_idx = train_test_split(df.index, test_size=0.3, stratify=df["fraudulent"], random_state=seed)
    df["split"] = "train"
    df.loc[test_idx, "split"] = "test"
    return df.reset_index(drop=True)


def score_with_engine(df: pd.DataFrame, config_name: str, batch_size: int, seed: int, engine_root: str, out_dir: Path) -> pd.DataFrame:
    if engine_root not in sys.path:
        sys.path.insert(0, engine_root)
    from scam_detector.config import cfg as default_cfg
    from scam_detector.pipeline import process_records

    cfg = default_cfg.model_copy(deep=True)
    CONFIGS[config_name](cfg)
    # The engine writes data/ and reputation files relative to the working directory; keep them with the results.
    sandbox = Path(out_dir) / "engine_cwd" / config_name
    shutil.rmtree(sandbox, ignore_errors=True)          # no state from an earlier run
    sandbox.mkdir(parents=True, exist_ok=True)
    previous = os.getcwd()
    os.chdir(sandbox)
    try:
        return _score_batches(df, config_name, batch_size, seed, cfg, process_records)
    finally:
        os.chdir(previous)


def _score_batches(df, config_name, batch_size, seed, cfg, process_records) -> pd.DataFrame:
    order = np.random.default_rng(seed).permutation(len(df))
    scores = np.full(len(df), np.nan)
    decisions = [""] * len(df)
    started = time.time()
    for start in range(0, len(df), batch_size):
        idx = order[start:start + batch_size]
        records = [to_record(df.iloc[i].to_dict(), int(i)) for i in idx]
        scored = process_records(records, config=cfg)
        for i, s in zip(idx, scored):
            scores[i] = float(s.get("scam_score", np.nan))
            decisions[i] = str(s.get("decision", ""))
        print(f"  [{config_name}] {min(start + batch_size, len(df))}/{len(df)} rows, {time.time() - started:.0f}s", flush=True)
    return pd.DataFrame({"job_id": df.get("job_id", pd.Series(range(len(df)))), "y": df["fraudulent"], "split": df["split"],
                         "scam_score": scores, "decision": decisions})


def summarise(name: str, scored: pd.DataFrame, subset: str) -> List[str]:
    from sklearn.metrics import average_precision_score, roc_auc_score

    part = scored if subset == "all" else scored[scored["split"] == "test"]
    part = part.dropna(subset=["scam_score"])
    y, s = part["y"].to_numpy(), part["scam_score"].to_numpy()
    auc = roc_auc_score(y, s) if len(set(y)) > 1 else float("nan")
    ap = average_precision_score(y, s) if len(set(y)) > 1 else float("nan")
    rows = []
    for t in THRESHOLDS:
        m = classification_at(y, s, t)
        rows.append(f"| {name} | {subset} | {t:.0f} | {m['recall']:.3f} [{m['recall_lo']:.3f}, {m['recall_hi']:.3f}] | "
                    f"{m['specificity']:.3f} [{m['specificity_lo']:.3f}, {m['specificity_hi']:.3f}] | {m['precision']:.3f} | {m['f1']:.3f} | {auc:.3f} | {ap:.3f} |")
    return rows


def baseline(df: pd.DataFrame, seed: int) -> pd.DataFrame:
    """TF-IDF + logistic regression on the same train split; scored on every row (train rows are in-sample, only 'test' counts)."""
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression

    def col(name: str) -> pd.Series:
        return df[name].astype("string").fillna("") if name in df else pd.Series([""] * len(df), index=df.index, dtype="string")

    text = (col("title") + " " + col("company_profile") + " " + col("description") + " " + col("requirements") + " " + col("benefits")).astype(str)
    vec = TfidfVectorizer(max_features=20000, ngram_range=(1, 2), min_df=2, sublinear_tf=True)
    train = df["split"] == "train"
    x_train = vec.fit_transform(text[train])
    model = LogisticRegression(max_iter=2000, class_weight="balanced").fit(x_train, df.loc[train, "fraudulent"])
    prob = model.predict_proba(vec.transform(text))[:, 1] * 100.0   # on the same 0-100 scale so the same thresholds apply
    return pd.DataFrame({"job_id": df.get("job_id", pd.Series(range(len(df)))), "y": df["fraudulent"], "split": df["split"], "scam_score": prob, "decision": ""})


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--csv", required=True, help="EMSCAD file, usually fake_job_postings.csv")
    p.add_argument("--out", required=True)
    p.add_argument("--configs", default="full,rules_only,anomaly_only,core11")
    p.add_argument("--batch-size", type=int, default=2000)
    p.add_argument("--limit", type=int, help="stratified subsample for a quick trial")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--engine-root", default=str(Path(__file__).resolve().parents[2] / "internScraper"))
    p.add_argument("--from-scores", action="store_true", help="skip the engine; read <out>/scores_*.csv")
    p.add_argument("--engine-only", action="store_true", help="internal: score one config, write its CSV and stop")
    args = p.parse_args(argv)

    out = Path(args.out).resolve()
    args.engine_root = str(Path(args.engine_root).resolve())
    out.mkdir(parents=True, exist_ok=True)
    df = load_emscad(args.csv, args.limit, args.seed)
    print(f"{len(df)} postings, {int(df['fraudulent'].sum())} fraudulent ({df['fraudulent'].mean():.1%}); {int((df['split'] == 'test').sum())} held out")

    results: Dict[str, pd.DataFrame] = {}
    for name in [c.strip() for c in args.configs.split(",") if c.strip()]:
        if name not in CONFIGS:
            raise SystemExit(f"unknown config {name}; choose from {sorted(CONFIGS)}")
        path = out / f"scores_{name}.csv"
        if args.engine_only:
            score_with_engine(df, name, args.batch_size, args.seed, args.engine_root, out).to_csv(path, index=False)
            continue
        if not args.from_scores:
            # The engine keeps state between runs in one process (scores shifted by up to ~6 points when configurations ran
            # back to back), so every configuration gets its own process and its own fresh working folder.
            cmd = [sys.executable, "-m", "screening.emscad_eval", "--csv", str(Path(args.csv).resolve()), "--out", str(out), "--configs", name,
                   "--engine-only", "--batch-size", str(args.batch_size), "--seed", str(args.seed), "--engine-root", args.engine_root]
            if args.limit:
                cmd += ["--limit", str(args.limit)]
            subprocess.run(cmd, check=True, cwd=Path(__file__).resolve().parents[1])
        results[name] = pd.read_csv(path)
    if args.engine_only:
        return
    results["tfidf_logreg"] = baseline(df, args.seed)
    results["tfidf_logreg"].to_csv(out / "scores_tfidf_logreg.csv", index=False)

    lines = ["# EMSCAD results", "", f"{len(df)} postings, {df['fraudulent'].mean():.1%} fraudulent, seed {args.seed}. "
             "Intervals are 95% Wilson. The logistic-regression baseline is trained on the 'train' split, so compare it on 'test' only.", "",
             "| Config | Rows | Threshold | Recall | Specificity | Precision | F1 | ROC-AUC | PR-AUC |", "|---|---|---|---|---|---|---|---|---|"]
    for name, scored in results.items():
        for subset in ("all", "test"):
            lines += summarise(name, scored, subset)
    text = "\n".join(lines) + "\n"
    (out / "results.md").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
