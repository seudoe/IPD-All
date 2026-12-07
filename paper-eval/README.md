# paper-eval

Scripts for the three experiments the paper still lacks. They live outside the production services and never write to the database. All were rehearsed on made-up data only; **nothing here is a result about iFind until real inputs go in.**

| Experiment | Question | Needs |
|---|---|---|
| `ranking/` | Does the hybrid (α = 0.4) rank better than lexical-only, semantic-only, BM25 and rank fusion? | 15–20 consenting CVs, 2 annotators |
| `hnsw/` | What recall and pure search time does HNSW give against exhaustive search? | nothing for the synthetic part; listing embeddings for the real part |
| `screening/` | How does the engine do on EMSCAD, with an ablation and a baseline? | the EMSCAD CSV (Kaggle: "Real / Fake Job Posting Prediction") |

Run everything from this folder. Two Python environments are used because the dependencies differ:

- ranking, hnsw and the tests: `..\vectoriser\.venv\Scripts\python` (has numpy, scipy, scikit-learn, hnswlib)
- screening: `..\internScraper\.venv\Scripts\python` (has the engine's dependencies)

Tests: `..\vectoriser\.venv\Scripts\python -m pytest tests -q` (18 tests).

## 1. Ranking study

```
# once, with Mongo access (read-only); consenting_user_ids.txt = one user _id per line, ONLY people who agreed in writing
set MONGODB_URI=...
python -m ranking.export_vectors --user-ids consenting_user_ids.txt --out data --cv-text-dir cv_texts

# OR, with CVs as PDFs instead of Mongo users (redacts, then encodes with the vectoriser's own models; skim the redaction):
#   python -m ranking.encode_pdfs --pdf-dir <folder of PDFs> --out data     (listings still come from export_vectors with an empty --user-ids file)

# build the blinded sheet (add alpha=0.2 etc. to tune alpha on the tune CVs)
python -m ranking.make_pool --listings data/listings.npz --cvs data/cvs.npz --out study1 --arms lexical,semantic,hybrid,bm25,rrf --tune-fraction 0.3

# give each annotator study1/annotation_sheet.csv (copied) + study1/cvs/*.txt. NOT key.json, NOT cv_mapping.private.json.
# they fill the `relevant` column with 1 or 0 for every row, independently.

python -m ranking.analyze --key study1/key.json --a study1/annotations_A.csv --b study1/annotations_B.csv --only test --out study1/report.md
```

Rehearsal on synthetic data: `python -m ranking.demo_synthetic`.

Decisions to write down before anyone looks at results:
- **Definition of relevant** (give annotators one paragraph): e.g. "the student could reasonably apply with this CV and the role fits their skills and level".
- **Strict or lenient** agreement is the headline. `analyze` prints both; pick one in advance.
- **α tuning**: choose α on the `tune` CVs only, then report that α on the `test` CVs.
- **Scoring is exhaustive**, not HNSW, and leaves out the deployed system's small location boosts (city, state, remote). Eq. 3 in the paper does not mention those boosts; either say so or leave them out of the claim.

Limits to state in the paper: with 15–20 CVs the Wilcoxon tests have little power; the annotators are authors; the pool only judges what some arm returned.

Privacy: CVs contain personal data. `export_vectors` refuses any user not in the consent list and renames CVs `cv01…`; keep `cv_mapping.private.json` and `cv_texts/` out of git and off shared drives.

## 2. HNSW

```
python -m hnsw.bench_hnsw --sizes 624,10000,100000 --queries 200 --out hnsw_synthetic.md
python -m hnsw.bench_hnsw --vectors data/bert.npy --queries 100 --out hnsw_real.md      # bert.npy = np.save of listings.npz["bert"]
```

- Pure search time: the vectors are in memory, so database time is excluded.
- Synthetic vectors are near-random in 768 dimensions, so their **recall is pessimistic** and not evidence about real embeddings; use them for the speed trend only. The real-vector run gives the recall for the paper.
- On the machine used for the rehearsal, 624 synthetic vectors took about 0.19 ms exhaustively and 0.10 ms through HNSW at ef = 50. Both are tiny, so a 1.9× ratio on 0.1 ms is not a user-visible gain. The paper's 5.4× (102 ms against 548 ms) was measured differently and the two numbers should not be mixed.
- Record the CPU (the script prints it).

## 3. EMSCAD screening

```
python -m screening.emscad_eval --csv fake_job_postings.csv --out emscad_results
python -m screening.emscad_eval --csv fake_job_postings.csv --out emscad_results --from-scores     # recompute metrics only
```

- Configurations: `full`, `rules_only`, `anomaly_only`, `core11` (the 7 rules added after the paper's Table 3 switched off). A quick check on made-up data confirmed that each switch changes the scores.
- The engine is unsupervised and scores every row; the logistic-regression baseline trains on 70% and both are compared on the held-out 30%.
- **Freeze the engine commit** before the real run and write the hash in the paper (`git -C ..\internScraper rev-parse HEAD`). The paper's Table 3 has 11 rules; the current code has 18.
- **What EMSCAD cannot test** (say so in the paper): it has no apply link and no company name, and salary is mostly empty, so the URL, company-graph and stipend rules cannot fire. The run measures mainly the text rules and the anomaly score. On data without links the engine also scores most legitimate rows high (on made-up data the rule layer alone flagged all of them at threshold 50), which is the absence-signal problem the paper already describes.
- Scoring is per batch (`--batch-size`, default 2,000): peer groups, duplicates and the isolation forest are computed within a batch, so results shift slightly with batch size. Fix it and report it. A full run is about 18k rows; on the rehearsal machine the engine scored roughly 40–60 rows per second after a one-off model load of about a minute.
- **Reproducibility:** the engine keeps state between runs (reputation and baseline files, and in-process caches); on made-up data a `full` run shifted by up to about 6 points when other configurations had run before it in the same process. The script therefore runs every configuration in its own process and a fresh working folder (`<out>/engine_cwd/<config>`); two clean runs gave identical scores. This is also worth a sentence in the paper: the production engine's scores depend on what it has scored before.
- Afterwards run `git status` in `internScraper`: a test run once modified `scam_detector/reputation.jsonl`. This script did not.
- **Missing-link patch (the numbers in the paper).** EMSCAD rows have no apply link, and the engine read the empty link
  as a domain that does not match the company, so `typosquat_domain` (0.70) fired on every row and the rules layer
  scored every posting at least 70. `screening/typosquat_fix.patch` makes a missing link neutral (similarity 1.0). It is
  applied only for this evaluation; the scraper in production is unchanged. To reproduce:

  ```
  git -C ..\internScraper apply ..\paper-eval\screening\typosquat_fix.patch
  python -m screening.emscad_eval --csv fake_job_postings.csv --out emscad_results
  git -C ..\internScraper checkout -- scam_detector/pipeline.py      # undo afterwards
  ```

## Not covered here

- Wilson error bars for the paper's Fig. 3 and the 1,610-listing re-run: the original script and the raw scrape were not found. `common/metrics.py` has `classification_at` (Wilson intervals included) ready for whenever the scores exist.
- Resume-extraction accuracy: see `resume-extractor-v3/reports`; its 32 gold labels are still unverified.
