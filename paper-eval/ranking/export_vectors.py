"""
READ-ONLY export of listing vectors and consenting students' CV vectors from MongoDB, in the .npz layout make_pool.py reads.

Nothing is written to the database. Only users whose _id is listed in --user-ids are exported (a safety net: a CV
must never leave the database without its owner's consent). CVs are renamed cv01, cv02, ... in random order; the
mapping back to users goes to cv_mapping.private.json, which must NOT be shared with annotators or committed.

Needs MONGODB_URI (and optionally MONGODB_DB_NAME, default "ifind") in the environment.

Usage:
  python -m ranking.export_vectors --user-ids consenting_user_ids.txt --out data/ [--cv-text-dir cv_texts/]
    cv_texts/<user _id>.txt  (optional) the CV text annotators read; also feeds the BM25 arm
"""

from __future__ import annotations

import argparse
import json
import os
import random
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

LIVE = "internships"
PLATFORM = "internships.this-platform"


def as_datetime(value):
    """Deadlines are real dates in some documents and ISO strings in others; anything unparseable counts as 'no deadline'."""
    if value is None or isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        return None


def listing_text(doc: dict) -> str:
    city = ", ".join(str(a.get("city")) for a in (doc.get("address") or []) if isinstance(a, dict) and a.get("city"))
    skills = ", ".join(str(s) for s in (doc.get("skills") or []))
    parts = [f"{doc.get('name', '')} at {doc.get('company', '')}", f"Location: {city or ('Remote' if doc.get('isRemote') else 'n/a')}",
             f"Skills: {skills}" if skills else "", str(doc.get("summary") or "")[:600]]
    return " | ".join(p for p in parts if p)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--user-ids", required=True, help="text file, one consenting user _id per line")
    p.add_argument("--out", required=True)
    p.add_argument("--cv-text-dir")
    p.add_argument("--seed", type=int, default=1)
    args = p.parse_args(argv)

    from bson import ObjectId
    from pymongo import MongoClient

    uri = os.environ.get("MONGODB_URI")
    if not uri:
        raise SystemExit("MONGODB_URI is not set")
    db = MongoClient(uri, serverSelectionTimeoutMS=15000)[os.environ.get("MONGODB_DB_NAME", "ifind")]
    now = datetime.now(timezone.utc)

    proj = {"name": 1, "company": 1, "summary": 1, "skills": 1, "address": 1, "isRemote": 1, "deadlineDate": 1, "tfidf_vector": 1, "bert_vector": 1}
    ids, tfidf, bert, texts = [], [], [], []
    for col, query in ((LIVE, {"$or": [{"isActive": True}, {"isActive": {"$exists": False}}]}),
                       (PLATFORM, {"status": "published", "isActive": {"$ne": False}})):
        for d in db[col].find({**query, "bert_vector": {"$type": "array"}, "tfidf_vector": {"$type": "array"}}, proj):
            deadline = as_datetime(d.get("deadlineDate"))
            if deadline is not None and getattr(deadline, "tzinfo", None) is None:
                deadline = deadline.replace(tzinfo=timezone.utc)
            if deadline is not None and deadline <= now:
                continue
            ids.append(f"{col}:{d['_id']}")
            tfidf.append(d["tfidf_vector"])
            bert.append(d["bert_vector"])
            texts.append(listing_text(d))

    wanted = [ObjectId(x.strip()) for x in Path(args.user_ids).read_text().split() if x.strip()]
    users = list(db["users"].find({"_id": {"$in": wanted}, "resume.bert_vector": {"$type": "array"}, "resume.tfidf_vector": {"$type": "array"}},
                                  {"resume.bert_vector": 1, "resume.tfidf_vector": 1}))
    order = list(range(len(users)))
    random.Random(args.seed).shuffle(order)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    mapping, cv_ids, cv_tfidf, cv_bert, cv_texts = {}, [], [], [], []
    text_dir = Path(args.cv_text_dir) if args.cv_text_dir else None
    for n, i in enumerate(order, start=1):
        u = users[i]
        cv_id = f"cv{n:02d}"
        mapping[cv_id] = str(u["_id"])
        cv_ids.append(cv_id)
        cv_tfidf.append(u["resume"]["tfidf_vector"])
        cv_bert.append(u["resume"]["bert_vector"])
        txt = text_dir / f"{u['_id']}.txt" if text_dir else None
        cv_texts.append(txt.read_text(encoding="utf-8") if txt and txt.exists() else "")

    np.savez(out / "listings.npz", ids=np.array(ids), tfidf=np.array(tfidf, dtype=np.float32), bert=np.array(bert, dtype=np.float32), texts=np.array(texts))
    cv_payload = dict(ids=np.array(cv_ids), tfidf=np.array(cv_tfidf, dtype=np.float32), bert=np.array(cv_bert, dtype=np.float32))
    if any(cv_texts):
        cv_payload["texts"] = np.array(cv_texts)
    np.savez(out / "cvs.npz", **cv_payload)
    (out / "cv_mapping.private.json").write_text(json.dumps(mapping, indent=1), encoding="utf-8")
    print(f"{len(ids)} listings, {len(cv_ids)} of {len(wanted)} requested CVs (the rest lack vectors) -> {out}")


if __name__ == "__main__":
    main()
