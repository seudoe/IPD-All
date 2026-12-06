"""
Turns one EMSCAD row into the record the scam_detector engine reads (the same keys internScraper's pipeline passes in).

EMSCAD columns: job_id, title, location, department, salary_range, company_profile, description, requirements,
benefits, telecommuting, has_company_logo, has_questions, employment_type, required_experience, required_education,
industry, function, fraudulent.

What EMSCAD does NOT have, and the consequence for the paper (state it there):
  - no apply link          -> the URL rules (typosquat, young domain, shared infrastructure) cannot fire
  - no company name        -> a stable pseudo-name is derived from the company profile text, so postings that share a
                              profile share a "company"; postings without a profile each get their own
  - salary mostly absent   -> the stipend rules rarely fire
So an EMSCAD run measures mainly the text rules and the anomaly score, not the whole engine.
"""

from __future__ import annotations

import hashlib
import re
from typing import Any, Dict

_EMPTY_SALARY = {"", "0-0", "0", "nan", "none"}


def _text(value: Any) -> str:
    if value is None:
        return ""
    s = str(value).strip()
    return "" if s.lower() == "nan" else s


def pseudo_company(profile: str, row_id: Any) -> str:
    if profile:
        return "Company " + hashlib.sha1(profile.lower().encode("utf-8")).hexdigest()[:8]
    return f"Company anon-{row_id}"


def stipend_from_salary(salary: str):
    """EMSCAD salary_range is text such as "20000-28000". Returns the midpoint as a number, or None when absent or unusable."""
    s = salary.replace(",", "").strip()
    if s.lower() in _EMPTY_SALARY:
        return None
    nums = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", s)]
    if not nums or max(nums) == 0:
        return None
    return sum(nums[:2]) / min(len(nums), 2)


def to_record(row: Dict[str, Any], position: int) -> Dict[str, Any]:
    job_id = _text(row.get("job_id")) or str(position)
    profile = _text(row.get("company_profile"))
    description = _text(row.get("description"))
    requirements = _text(row.get("requirements"))
    location = _text(row.get("location"))
    city = location.split(",")[-1].strip() if location else ""
    remote = _text(row.get("telecommuting")) in ("1", "1.0", "True", "true")
    record: Dict[str, Any] = {
        "_id": f"emscad-{job_id}",
        "name": _text(row.get("title")),
        "company": pseudo_company(profile, job_id),
        "applyLink": None,
        "summary": description[:2000],
        "description": (description + ("\n\nRequirements: " + requirements if requirements else ""))[:6000],
        "location": city or ("Remote" if remote else ""),
        "isRemote": remote,
        "perks": _text(row.get("benefits")) or None,
        "skills": [],
    }
    stipend = stipend_from_salary(_text(row.get("salary_range")))
    if stipend is not None:
        record["stipend"] = stipend
    return record
