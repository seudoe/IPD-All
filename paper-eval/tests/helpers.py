"""Test helpers: a made-up file in EMSCAD's column layout. It says nothing about real fraud; it only lets the code run end to end."""

import numpy as np
import pandas as pd

LEGIT = ["Software engineer intern to build web features with Python and React.", "Marketing associate for campaign planning, reports and social media.",
         "Accounts assistant: reconcile invoices, support the monthly close.", "Data analyst intern working with SQL dashboards and weekly reports."]
FRAUD = ["Earn $5000 weekly from home! Send a registration fee of $50 to start, no experience needed.", "Urgent hiring!!! Pay a refundable deposit and receive your laptop. Contact us on telegram.",
         "Work from home data entry, guaranteed income. Wire the training fee today to secure your seat."]


def make_fake_emscad(n: int = 300, fraud_rate: float = 0.1, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(n):
        fraud = int(rng.random() < fraud_rate)
        body = rng.choice(FRAUD if fraud else LEGIT)
        rows.append({
            "job_id": i + 1, "title": f"{'Home based agent' if fraud else 'Intern'} {i}", "location": "US, NY, New York",
            "department": "", "salary_range": "" if rng.random() < 0.8 else "20000-28000",
            "company_profile": "" if fraud and rng.random() < 0.7 else f"We are company number {i % 40}, a growing team.",
            "description": body + f" Posting {i}.", "requirements": "Good communication.", "benefits": "",
            "telecommuting": int(fraud and rng.random() < 0.6), "has_company_logo": int(not fraud), "has_questions": int(not fraud),
            "employment_type": "Full-time", "required_experience": "", "required_education": "", "industry": "", "function": "",
            "fraudulent": fraud,
        })
    return pd.DataFrame(rows)
