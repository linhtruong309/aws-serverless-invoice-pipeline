"""Write the JSON fixtures the TypeScript GraphQL API depends on.

1. graphql/test/fixtures/validation_cases.json
   Invoices with the issues the Python validate() returns for them. The TypeScript port of
   validate() must return exactly the same messages, so a human correction in the dashboard
   is judged by the same rules as the parser Lambda.

2. graphql/dev/seed.json
   Real pipeline output for every sample PDF (the LLM call is faked with the known-good
   answer), used by the local GraphQL server so the dashboard can be tried without AWS.

Run from the repo root after changing invoice_parser.validate() or the sample invoices:

    python scripts/export_ts_fixtures.py

tests/test_ts_fixtures.py fails in CI if the committed files are out of date.
"""
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from extraction import extract_invoice  # noqa: E402
from invoice_parser import validate  # noqa: E402

SAMPLES = ROOT / "sample_invoices"
EXPECTED = json.loads((SAMPLES / "expected.json").read_text(encoding="utf-8"))
VALIDATION_FILE = ROOT / "graphql" / "test" / "fixtures" / "validation_cases.json"
SEED_FILE = ROOT / "graphql" / "dev" / "seed.json"


def from_expected(want):
    """expected.json entry -> the dict shape parse_invoice() returns."""
    return {
        "invoice_no": want["invoice_no"],
        "date": want["date"],
        "line_items": [
            {k: item[k] for k in ("desc", "qty", "unit_price", "amount", "vat_rate")} for item in want["items"]
        ],
        "subtotal": want["subtotal"],
        "discount": want["discount"],
        "vat_by_rate": want["vat_by_rate"],
        "grand_total": want["grand_total"],
    }


def line(desc, qty, price, vat_rate, amount=None):
    return {"desc": desc, "qty": qty, "unit_price": price, "amount": qty * price if amount is None else amount,
            "vat_rate": vat_rate}


def edited(base, **changes):
    inv = copy.deepcopy(base)
    inv.update(changes)
    return inv


def validation_cases():
    cases = [{"name": f"golden {name}", "invoice": from_expected(want)} for name, want in EXPECTED.items()]

    simple = {
        "invoice_no": "X-1", "date": "01/01/2026",
        "line_items": [line("a", 2, 1000, 10)],
        "subtotal": 2000, "discount": 0, "vat_by_rate": {"10": 200}, "grand_total": 2200,
    }
    mixed = from_expected(EXPECTED["invoice_02_mixed_vat.pdf"])
    discounted = from_expected(EXPECTED["invoice_05_english.pdf"])

    cases += [
        {"name": "consistent invoice", "invoice": simple},
        {"name": "line math error", "invoice": edited(simple, line_items=[line("a", 2, 1000, 10, amount=2500)])},
        {"name": "subtotal mismatch", "invoice": edited(simple, subtotal=1999)},
        {"name": "missing grand total", "invoice": edited(simple, grand_total=None)},
        {"name": "missing subtotal", "invoice": edited(simple, subtotal=None)},
        {"name": "missing header fields", "invoice": edited(simple, invoice_no=None, date="")},
        {"name": "no line items", "invoice": edited(simple, line_items=[])},
        {"name": "wrong VAT amount", "invoice": edited(simple, vat_by_rate={"10": 900}, grand_total=2900)},
        {"name": "VAT rate missing from footer", "invoice": edited(simple, vat_by_rate={}, grand_total=2000)},
        {"name": "zero subtotal skips VAT check", "invoice": edited(simple, subtotal=0, grand_total=200)},
        # 25 x 10% = 2.5: Python rounds half to even (2), Math.round would give 3
        {"name": "half-way VAT rounds to even", "invoice": {
            "invoice_no": "R-1", "date": "01/01/2026", "line_items": [line("a", 1, 25, 10)],
            "subtotal": 25, "discount": 0, "vat_by_rate": {"10": 4}, "grand_total": 29}},
        # Rates appear 10 then 8: issue order must follow first appearance, not numeric order
        {"name": "issue order follows line order", "invoice": {
            "invoice_no": "O-1", "date": "01/01/2026",
            "line_items": [line("a", 1, 100000, 10), line("b", 1, 100000, 8)],
            "subtotal": 200000, "discount": 0, "vat_by_rate": {"8": 1, "10": 1}, "grand_total": 200002}},
        {"name": "mixed VAT with one wrong rate",
         "invoice": edited(mixed, vat_by_rate={**mixed["vat_by_rate"], "8": mixed["vat_by_rate"]["8"] + 500})},
        {"name": "discount scales VAT base", "invoice": discounted},
        {"name": "discount changed without VAT", "invoice": edited(discounted, discount=discounted["discount"] + 1000)},
        {"name": "line without VAT rate", "invoice": edited(simple, line_items=[line("a", 2, 1000, None)])},
    ]
    for case in cases:
        case["issues"] = validate(copy.deepcopy(case["invoice"]))
    return cases


class FakeBedrock:
    """Answers like a well-behaved model: the known-correct values from expected.json."""

    def __init__(self, want):
        self.reply = json.dumps(from_expected(want))

    def converse(self, **kwargs):
        return {"output": {"message": {"content": [{"text": self.reply}]}}}


def seed_items():
    items = []
    for n, name in enumerate(sorted(EXPECTED), 1):
        parsed = extract_invoice((SAMPLES / name).read_bytes(), llm_client=FakeBedrock(EXPECTED[name]))
        # Same rule as src/lambda_function.py
        clean = parsed["extraction_method"] == "rules" and not parsed["issues"]
        items.append({
            "source_key": name,
            "bucket": "local-samples",
            "status": "PARSED" if clean else "NEEDS_REVIEW",
            "received_at": f"2026-11-0{n}T09:00:00+00:00",
            **{k: v for k, v in parsed.items() if v is not None},
        })
    return items


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    write_json(VALIDATION_FILE, validation_cases())
    write_json(SEED_FILE, seed_items())
    print(f"wrote {VALIDATION_FILE.relative_to(ROOT)} and {SEED_FILE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
