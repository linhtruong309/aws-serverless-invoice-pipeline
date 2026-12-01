"""The TypeScript API ports validate() and loads a local seed. Both fixtures are generated from
the Python code, so fail if someone changes the Python rules without regenerating them."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import export_ts_fixtures as fx  # noqa: E402

HINT = "out of date: run `python scripts/export_ts_fixtures.py` and commit the result"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_validation_cases_match_python_validate():
    assert load(fx.VALIDATION_FILE) == fx.validation_cases(), HINT


def test_local_seed_matches_pipeline_output():
    assert load(fx.SEED_FILE) == fx.seed_items(), HINT


def test_seed_has_invoices_to_review():
    statuses = {item["source_key"]: item["status"] for item in load(fx.SEED_FILE)}
    assert statuses["invoice_06_wrong_total.pdf"] == "NEEDS_REVIEW"
    assert statuses["invoice_07_unfamiliar_layout.pdf"] == "NEEDS_REVIEW"
    assert statuses["invoice_01_grid.pdf"] == "PARSED"
