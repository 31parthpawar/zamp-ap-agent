#!/usr/bin/env python3
"""
Single source of truth for the AP Invoice Agent demo data.

From the master data defined below this script writes, so they can never drift:
  samples/01_happy_path.pdf ... samples/10_over_limit.pdf   (the 10 test invoices)
  samples/manifest.json                                     ("Try sample" buttons)
  samples/EXPECTED.md                                       (expected decision per sample)
  supabase/seed.sql                                         (reset_demo() + seed rows)

Deterministic: reportlab runs in invariant mode and the scan effects use fixed seeds, so
re-running produces the same files. All business maths is asserted before anything is written.

    python -m pip install -r scripts/requirements.txt
    python scripts/generate_samples.py
"""
from __future__ import annotations

import io
import json
import random
from datetime import date, timedelta
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from PIL import Image, ImageFilter
from reportlab.lib import colors
from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent
SAMPLES_DIR = ROOT / "samples"
SEED_SQL = ROOT / "supabase" / "seed.sql"

TODAY = date(2026, 12, 3)  # demo "today"; all invoice dates are in Nov 2026
PAGE_W, PAGE_H = A4
M = 36  # page margin (pt)

# =====================================================================================
# Master data
# =====================================================================================

COMPANY = {
    "legal_name": "Meridale Engineering Works Pvt. Ltd.",
    "gstin": "27AAKCM4821H1Z3",
    "state_code": "27",
    "address_lines": ["Plot No. D-14, MIDC Chakan Phase II", "Khed, Pune 410501, Maharashtra"],
}
COMPANY["address"] = ", ".join(COMPANY["address_lines"])

STATE_NAMES = {"07": "Delhi", "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "33": "Tamil Nadu"}

VENDORS = [
    {
        "id": "V001",
        "legal_name": "Kaveri Corrugated Packaging Solutions Pvt. Ltd.",
        "aliases": ["Kaveri Packaging"],
        "gstin": "29AAGCK7315M1ZP",
        "state_code": "29",
        "address_lines": ["Survey No. 84/2, Jigani Industrial Area", "Anekal Taluk, Bengaluru 560105, Karnataka"],
        "contact_name": "Ramya Hegde",
        "contact_email": "ramya.hegde@example.com",
        "contact_phone": "+91 98450 31762",
        "payment_terms": "Net 30",
        "terms_days": 30,
        "layout": "A",
        "logo": "KC",
    },
    {
        "id": "V002",
        "legal_name": "Bhavani Alloy Castings Pvt. Ltd.",
        "aliases": ["Bhavani Castings"],
        "gstin": "24AADCB5520Q1Z8",
        "state_code": "24",
        "address_lines": ["Plot 217, GIDC Phase III, Vatva", "Ahmedabad 382445, Gujarat"],
        "contact_name": "Nirav Desai",
        "contact_email": "nirav.desai@example.com",
        "contact_phone": "+91 97250 44813",
        "payment_terms": "Net 45",
        "terms_days": 45,
        "layout": "B",
        "logo": "B",
    },
    {
        "id": "V003",
        "legal_name": "Nilgiri Electro Controls LLP",
        "aliases": [],
        "gstin": "33AAPFN6634D1ZK",
        "state_code": "33",
        "address_lines": ["No. 42, SIDCO Industrial Estate, Kurichi", "Coimbatore 641021, Tamil Nadu"],
        "contact_name": "Karthik Subramanian",
        "contact_email": "karthik.s@example.com",
        "contact_phone": "+91 94431 20587",
        "payment_terms": "Net 30",
        "terms_days": 30,
        "layout": "C",
        "logo": "NE",
    },
    {
        "id": "V004",
        "legal_name": "Purandar Fasteners Pvt. Ltd.",
        "aliases": [],
        "gstin": "27AACCP9081R1Z4",
        "state_code": "27",
        "address_lines": ["Gat No. 312, Sinnar MIDC", "Nashik 422113, Maharashtra"],
        "contact_name": "Snehal Kulkarni",
        "contact_email": "snehal.kulkarni@example.com",
        "contact_phone": "+91 98220 67314",
        "payment_terms": "Net 30",
        "terms_days": 30,
        "layout": "D",
        "logo": "PF",
    },
    {
        "id": "V005",
        "legal_name": "Raisina Safetywear Pvt. Ltd.",
        "aliases": ["Raisina Safety"],
        "gstin": "07AAHCR2247L1ZX",
        "state_code": "07",
        "address_lines": ["B-46, Okhla Industrial Area Phase II", "New Delhi 110020, Delhi"],
        "contact_name": "Aditi Malhotra",
        "contact_email": "aditi.malhotra@example.com",
        "contact_phone": "+91 98110 52946",
        "payment_terms": "Net 30",
        "terms_days": 30,
        "layout": "E",
        "logo": "R",
    },
]
VENDOR_BY_ID = {v["id"]: v for v in VENDORS}
for _v in VENDORS:
    _v["address"] = ", ".join(_v["address_lines"])

# Look-alike impersonator for sample #6. NOT seeded: GSTIN and bank are not on record.
FAKE_VENDOR = {
    "id": None,
    "legal_name": "Kaveri Corrugated Packing Solutions Pvt. Ltd.",
    "gstin": "29AAKCK7351N1ZQ",
    "state_code": "29",
    "address_lines": ["No. 17, 2nd Cross, Peenya Industrial Area", "Bengaluru 560058, Karnataka"],
    "contact_email": "billing.kaveri@example.com",
    "contact_phone": "+91 80471 90236",
    "terms_days": 30,
    "payment_terms": "Net 30",
    "layout": "A",  # the impersonator copies the real vendor's invoice template
    "logo": "KC",
}
LOOKALIKE_TARGET = "V001"

BANK_ACCOUNTS = [
    {"id": 1, "vendor_id": "V001", "account_number": "50200048317265", "ifsc": "HDFC0001882", "bank_name": "HDFC Bank", "branch": "Jigani, Bengaluru", "is_primary": True},
    {"id": 2, "vendor_id": "V002", "account_number": "004105012947", "ifsc": "ICIC0000041", "bank_name": "ICICI Bank", "branch": "Vatva GIDC, Ahmedabad", "is_primary": True},
    {"id": 3, "vendor_id": "V002", "account_number": "16780200004418", "ifsc": "BARB0VATVAX", "bank_name": "Bank of Baroda", "branch": "Vatva, Ahmedabad", "is_primary": False},
    {"id": 4, "vendor_id": "V003", "account_number": "38716204592", "ifsc": "SBIN0007163", "bank_name": "State Bank of India", "branch": "Kurichi, Coimbatore", "is_primary": True},
    {"id": 5, "vendor_id": "V004", "account_number": "921020038164572", "ifsc": "UTIB0001594", "bank_name": "Axis Bank", "branch": "Sinnar, Nashik", "is_primary": True},
    {"id": 6, "vendor_id": "V005", "account_number": "0943002100075512", "ifsc": "PUNB0094300", "bank_name": "Punjab National Bank", "branch": "Okhla Phase II, New Delhi", "is_primary": True},
]

# Bank details printed on invoices that must NOT match the record.
CHANGED_BANK_05 = {"account_number": "9813470026", "ifsc": "KKBK0008341", "bank_name": "Kotak Mahindra Bank", "branch": "Gandhipuram, Coimbatore"}
FAKE_BANK_06 = {"account_number": "073663400001289", "ifsc": "YESB0000736", "bank_name": "Yes Bank", "branch": "Peenya, Bengaluru"}

# vendor_items: the vendor's fixed GST rate per HSN
VENDOR_ITEMS = [
    {"id": 1, "vendor_id": "V001", "hsn": "48191010", "description": "5-ply corrugated carton 600x400x400 mm", "gst_rate": 5},
    {"id": 2, "vendor_id": "V001", "hsn": "48089000", "description": "Corrugated partition insert set (12 cell)", "gst_rate": 5},
    {"id": 3, "vendor_id": "V001", "hsn": "48239090", "description": "Paper edge protector 50x50x1000 mm", "gst_rate": 5},
    {"id": 4, "vendor_id": "V002", "hsn": "73259999", "description": "SG iron pump housing casting, drg. MEW-PH-220", "gst_rate": 18},
    {"id": 5, "vendor_id": "V002", "hsn": "73251000", "description": "Grey iron flange blank 150 NB", "gst_rate": 18},
    {"id": 6, "vendor_id": "V003", "hsn": "85371000", "description": "DOL starter panel 7.5 kW, IP54", "gst_rate": 18},
    {"id": 7, "vendor_id": "V003", "hsn": "85365090", "description": "Push-button switch 22 mm, 1NO+1NC", "gst_rate": 18},
    {"id": 8, "vendor_id": "V003", "hsn": "85364900", "description": "Control relay 24 V DC, 4 C/O", "gst_rate": 18},
    {"id": 9, "vendor_id": "V004", "hsn": "73181500", "description": "Hex bolt M16x80 Gr 10.9 (box of 100)", "gst_rate": 18},
    {"id": 10, "vendor_id": "V004", "hsn": "73181600", "description": "Hex nut M16 Gr 10 (box of 200)", "gst_rate": 18},
    {"id": 11, "vendor_id": "V004", "hsn": "73182200", "description": "Plain washer M16 (box of 500)", "gst_rate": 18},
    {"id": 12, "vendor_id": "V005", "hsn": "62113390", "description": "Flame-retardant coverall, navy", "gst_rate": 18},
    {"id": 13, "vendor_id": "V005", "hsn": "65061090", "description": "Safety helmet HDPE, ratchet type", "gst_rate": 18},
    {"id": 14, "vendor_id": "V005", "hsn": "64034000", "description": "Safety shoe S3, steel toe", "gst_rate": 18},
    {"id": 15, "vendor_id": "V005", "hsn": "61161000", "description": "Cut-resistant gloves, level 5", "gst_rate": 18},
]


def item(vendor_id: str, hsn: str) -> dict:
    for it in VENDOR_ITEMS:
        if it["vendor_id"] == vendor_id and it["hsn"] == hsn:
            return it
    raise KeyError((vendor_id, hsn))


def po_line(line_no: int, vendor_id: str, hsn: str, qty: int, unit: str, rate: str) -> dict:
    return {"line_no": line_no, "hsn": hsn, "description": item(vendor_id, hsn)["description"],
            "qty_ordered": qty, "unit": unit, "rate": D(rate), "qty_billed": 0}


PURCHASE_ORDERS = [
    {"po_number": "PO-1001", "vendor_id": "V001", "po_date": date(2026, 10, 12), "payment_mode": "full_order", "lines": [
        po_line(1, "V001", "48191010", 1200, "Nos", "64.50"),
        po_line(2, "V001", "48089000", 800, "Nos", "18.75"),
        po_line(3, "V001", "48239090", 600, "Nos", "22.40"),
    ]},
    {"po_number": "PO-1002", "vendor_id": "V002", "po_date": date(2026, 10, 15), "payment_mode": "full_order", "lines": [
        po_line(1, "V002", "73259999", 100, "Nos", "1480.00"),
    ]},
    {"po_number": "PO-1005", "vendor_id": "V003", "po_date": date(2026, 10, 8), "payment_mode": "full_order", "lines": [
        po_line(1, "V003", "85371000", 6, "Nos", "18600.00"),
        po_line(2, "V003", "85365090", 120, "Nos", "145.00"),
    ]},
    {"po_number": "PO-1007", "vendor_id": "V005", "po_date": date(2026, 10, 14), "payment_mode": "full_order", "lines": [
        po_line(1, "V005", "65061090", 150, "Nos", "385.00"),
        po_line(2, "V005", "61161000", 400, "Pairs", "96.50"),
    ]},
    {"po_number": "PO-1008", "vendor_id": "V004", "po_date": date(2026, 10, 20), "payment_mode": "per_delivery", "lines": [
        po_line(1, "V004", "73181500", 100, "Box", "2450.00"),
    ]},
    {"po_number": "PO-1009", "vendor_id": "V004", "po_date": date(2026, 10, 22), "payment_mode": "full_order", "lines": [
        po_line(1, "V004", "73181600", 40, "Box", "1320.00"),
        po_line(2, "V004", "73182200", 30, "Box", "865.00"),
    ]},
    {"po_number": "PO-1010", "vendor_id": "V005", "po_date": date(2026, 10, 5), "payment_mode": "full_order", "lines": [
        po_line(1, "V005", "62113390", 180, "Nos", "1870.00"),
        po_line(2, "V005", "65061090", 300, "Nos", "365.00"),
        po_line(3, "V005", "64034000", 119, "Pairs", "1592.38"),
    ]},
]
for _po in PURCHASE_ORDERS:
    _po["status"] = "open"
    # PO total = value excluding GST
    _po["total"] = sum((ln["rate"] * ln["qty_ordered"] for ln in _po["lines"]), D("0"))
PO_BY_NUMBER = {p["po_number"]: p for p in PURCHASE_ORDERS}

# GRN lines: (po_line_no, qty_received, qty_accepted)
GRNS = [
    {"grn_number": "GRN-3001", "po_number": "PO-1001", "received_date": date(2026, 10, 28), "lines": [(1, 1200, 1200), (2, 800, 800), (3, 600, 600)]},
    {"grn_number": "GRN-3002", "po_number": "PO-1002", "received_date": date(2026, 11, 3), "lines": [(1, 50, 50)]},
    {"grn_number": "GRN-3003", "po_number": "PO-1002", "received_date": date(2026, 11, 13), "lines": [(1, 50, 50)]},
    {"grn_number": "GRN-3004", "po_number": "PO-1005", "received_date": date(2026, 10, 30), "lines": [(1, 6, 6), (2, 120, 120)]},
    {"grn_number": "GRN-3005", "po_number": "PO-1007", "received_date": date(2026, 10, 31), "lines": [(1, 150, 150), (2, 400, 400)]},
    {"grn_number": "GRN-3006", "po_number": "PO-1008", "received_date": date(2026, 11, 14), "lines": [(1, 60, 60)]},
    {"grn_number": "GRN-3007", "po_number": "PO-1009", "received_date": date(2026, 11, 12), "lines": [(1, 40, 40), (2, 30, 30)]},
    {"grn_number": "GRN-3008", "po_number": "PO-1010", "received_date": date(2026, 11, 17), "lines": [(1, 180, 180), (2, 300, 300), (3, 119, 119)]},
]

PLACE_OF_SUPPLY = "Maharashtra (27)"

# =====================================================================================
# The 10 samples
#   lines: [(po_line_no, qty)] -> description / HSN / unit / rate copied from the PO line
# =====================================================================================

SAMPLES = [
    {
        "key": "01", "file": "01_happy_path.pdf", "title": "Happy path",
        "description": "Clean 3-line invoice from Kaveri Corrugated, exact match to PO-1001 and GRN-3001.",
        "vendor_id": "V001", "po": "PO-1001", "inv_no": "KCP/26-27/0318", "date": date(2026, 11, 4),
        "lines": [(1, 1200), (2, 800), (3, 600)],
        "expected_status": "Approved", "expected_review_list": None, "run_after": None,
        "fires": "Nothing. All checks pass, score 100.",
    },
    {
        "key": "02", "file": "02_split_part1.pdf", "title": "Split invoice, part 1",
        "description": "Bhavani Castings bills 50 of 100 units on PO-1002; GRN-3002 accepted 50.",
        "vendor_id": "V002", "po": "PO-1002", "inv_no": "INV-0042", "date": date(2026, 11, 5),
        "lines": [(1, 50)],
        "expected_status": "Approved", "expected_review_list": None, "run_after": None,
        "fires": "Nothing. Billable now = 100 accepted - 0 billed = 100 >= 50. Ledger: PO-1002 line 1 qty_billed 0 -> 50.",
    },
    {
        "key": "03", "file": "03_split_part2.pdf", "title": "Split invoice, part 2",
        "description": "Same PO, item and qty as #2 with a new number 10 days later; second GRN covers it (legit split).",
        "vendor_id": "V002", "po": "PO-1002", "inv_no": "INV-0057", "date": date(2026, 11, 15),
        "lines": [(1, 50)],
        "expected_status": "Approved", "expected_review_list": None, "run_after": "02_split_part1.pdf",
        "fires": "Nothing (no deduction). Duplicate stage notes a legitimate split invoice vs INV-0042: different number "
                 "(normalised '57' vs '42'), same PO/item/qty, dates 10 days apart, unbilled accepted qty 50 covers it "
                 "(covered by GRN-3003). Ledger: qty_billed 50 -> 100.",
    },
    {
        "key": "04", "file": "04_duplicate_scan.pdf", "title": "Duplicate (scanned copy)",
        "description": "Scanned copy of #2 with the invoice number written as just \"42\"; no text layer.",
        "base": "02", "inv_no": "42", "scan": "flatbed",
        "expected_status": "Rejected", "expected_review_list": None, "run_after": "02_split_part1.pdf",
        "fires": "Duplicate (stage 6): normalised invoice number '42' equals INV-0042 (#2) from the same vendor -> Rejected, "
                 "linked to #2. No vendor email. Stage 2 detects a scan (no text layer). If #3 was already approved, PO-1002 is "
                 "fully billed so stage 5 will ALSO raise Majors (PO fully billed / qty > ordered - billed); the status is "
                 "still Rejected because the duplicate rule comes first. Run straight after #2 to see only the duplicate.",
    },
    {
        "key": "05", "file": "05_bank_changed.pdf", "title": "Bank account changed",
        "description": "Nilgiri Electro Controls: perfect match to PO-1005, but bank account and IFSC differ from record.",
        "vendor_id": "V003", "po": "PO-1005", "inv_no": "NEC/1187/26-27", "date": date(2026, 11, 10),
        "lines": [(1, 6), (2, 120)], "bank_override": CHANGED_BANK_05,
        "expected_status": "Needs review", "expected_review_list": "Critical", "run_after": None,
        "fires": "Only BANK_MISMATCH (Critical, stage 3): invoice A/c 9813470026 / KKBK0008341 vs record 38716204592 / "
                 "SBIN0007163. All later stages run and pass. Verification email to Karthik Subramanian (contact on record).",
    },
    {
        "key": "06", "file": "06_lookalike_vendor.pdf", "title": "Look-alike vendor",
        "description": "\"Kaveri Corrugated Packing Solutions\" (~95% similar to a real vendor), GSTIN and bank not on record.",
        "vendor": FAKE_VENDOR, "po": "PO-1001", "inv_no": "KCP/26-27/0341", "date": date(2026, 11, 21),
        "explicit_lines": [("V001", "48191010", 900, "Nos", "64.50"), ("V001", "48089000", 1500, "Nos", "18.75")],
        "bank_override": FAKE_BANK_06,
        "expected_status": "Needs review", "expected_review_list": "Critical", "run_after": None,
        "fires": "Only the impersonation check (Critical, stage 3): GSTIN 29AAKCK7351N1ZQ not on record and the name is "
                 "{sim} similar to 'Kaveri Corrugated Packaging Solutions Pvt. Ltd.' (threshold 0.85). Pipeline STOPS at stage 3; "
                 "stages 4-6 do not run. No vendor email.",
    },
    {
        "key": "07", "file": "07_scan_no_po.pdf", "title": "Scan without PO number",
        "description": "Photographed Raisina Safetywear invoice with no PO number anywhere; otherwise clean.",
        "vendor_id": "V005", "po": "PO-1007", "print_po": False, "inv_no": "RSW/2026/1478", "date": date(2026, 11, 9),
        "lines": [(1, 150), (2, 400)], "scan": "photo",
        "expected_status": "Needs review", "expected_review_list": "Major", "run_after": None,
        "fires": "Only PO_MISSING (Major, stage 4); stage 5 cannot match a PO (should not add a second Major). Score 75. "
                 "Vendor email to Aditi Malhotra asking for the PO number. Stage 2 detects a scan. If the clerk enters "
                 "PO-1007 and re-runs, it matches PO-1007 / GRN-3005 exactly and is approved.",
    },
    {
        "key": "08", "file": "08_partial_delivery.pdf", "title": "Partial delivery",
        "description": "Purandar Fasteners bills all 100 boxes on per-delivery PO-1008; only 60 received and accepted.",
        "vendor_id": "V004", "po": "PO-1008", "inv_no": "PF/26-27/0912", "date": date(2026, 11, 18),
        "lines": [(1, 100)],
        "expected_status": "Partially approved", "expected_review_list": None, "run_after": None,
        "fires": "Only the partial rule (stage 5): qty 100 > billable now 60 on a per_delivery PO -> approve 60, hold 40. "
                 "No Minor/Major, score 100. Vendor note: approved for 60 units delivered, remaining 40 paid on delivery. "
                 "Ledger: PO-1008 line 1 qty_billed 0 -> 60.",
    },
    {
        "key": "09", "file": "09_gst_error.pdf", "title": "Wrong GST type",
        "description": "Maharashtra vendor charges IGST 18% to a Maharashtra buyer instead of CGST 9% + SGST 9%.",
        "vendor_id": "V004", "po": "PO-1009", "inv_no": "PF/26-27/0937", "date": date(2026, 11, 20),
        "lines": [(1, 40), (2, 30)], "tax_override": "IGST",
        "expected_status": "Needs review", "expected_review_list": "Major", "run_after": None,
        "fires": "Only GST_TAX_TYPE (Major, stage 4): vendor state 27 = buyer state 27, expected CGST+SGST, found IGST. "
                 "Total rate 18% matches vendor_items; tax maths and 3-way match pass; CGST = SGST must NOT fire (both absent). "
                 "Score 75. Vendor email asking for a corrected invoice.",
    },
    {
        "key": "10", "file": "10_over_limit.pdf", "title": "Over approval limit",
        "description": "Clean Raisina Safetywear invoice for exactly Rs. 7,50,000.00 against PO-1010.",
        "vendor_id": "V005", "po": "PO-1010", "inv_no": "RSW/2026/1503", "date": date(2026, 11, 24),
        "lines": [(1, 180), (2, 300), (3, 119)],
        "expected_status": "Awaiting manager approval", "expected_review_list": None, "run_after": None,
        "fires": "No reason code (score 100 -> Approved) but the total 7,50,000.00 > approval limit 5,00,000 -> "
                 "Awaiting manager approval (pending_status Approved). No vendor email.",
    },
]

# Scan styles (fixed seeds)
SCAN_STYLES = {
    "flatbed": {"seed": 4042, "dpi": 170, "angle": 1.4, "blur": 0.55, "noise": 6.0, "photo": False},
    "photo": {"seed": 7007, "dpi": 160, "angle": -1.7, "blur": 0.75, "noise": 9.0, "photo": True},
}

# =====================================================================================
# Rules mirrored from src/lib/rules/normalize.ts and src/config.ts
# =====================================================================================

VENDOR_NAME_STOPWORDS = ["private limited", "pvt ltd", "pvt", "private", "limited", "ltd", "llp"]
INVOICE_NUMBER_PREFIXES = ["invoice no", "invoice", "inv no", "inv", "bill no", "bill", "no"]
GST_STATE_CODES = {f"{i:02d}" for i in range(1, 39) if i not in (25, 28)} | {"97", "99"}
NAME_SIMILARITY_THRESHOLD = 0.85
APPROVAL_LIMIT = D("500000")

import re  # noqa: E402


def normalize_vendor_name(name: str) -> str:
    if not name:
        return ""
    s = " " + re.sub(r"[^a-z0-9]+", " ", name.lower()) + " "
    for w in VENDOR_NAME_STOPWORDS:
        s = " ".join(s.split(f" {w} "))
    return re.sub(r"\s+", " ", s).strip()


def normalize_invoice_number(num: str) -> str:
    if not num:
        return ""
    s = num.lower().strip()
    changed = True
    while changed:
        changed = False
        for p in INVOICE_NUMBER_PREFIXES:
            rx = re.compile("^" + p.replace(" ", r"[\s.]*") + r"(?=[\s.:#/\-_0-9])[\s.:#/\-_]*")
            if rx.search(s) and len(rx.sub("", s, count=1)) > 0:
                s = rx.sub("", s, count=1)
                changed = True
    s = re.sub(r"[^a-z0-9]", "", s)
    s = re.sub(r"^0+(?=.)", "", s)
    return s


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        prev = cur
    return prev[len(b)]


def similarity(a: str, b: str) -> float:
    if not a and not b:
        return 1.0
    return 1 - levenshtein(a, b) / max(len(a), len(b))


def validate_gstin(g: str) -> bool:
    g = g.upper().replace(" ", "")
    return (len(g) == 15 and g[:2] in GST_STATE_CODES and re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", g[2:12]) is not None
            and re.fullmatch(r"[1-9A-Z]Z[0-9A-Z]", g[12:]) is not None)


IFSC_RX = re.compile(r"[A-Z]{4}0[A-Z0-9]{6}")

# =====================================================================================
# Money helpers
# =====================================================================================

def q2(x: D) -> D:
    return x.quantize(D("0.01"), rounding=ROUND_HALF_UP)


def inr(x: D) -> str:
    """Indian digit grouping: 1234567.5 -> '12,34,567.50'."""
    s = f"{q2(x):.2f}"
    neg = s.startswith("-")
    s = s.lstrip("-")
    ip, fp = s.split(".")
    if len(ip) > 3:
        head, tail = ip[:-3], ip[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        ip = ",".join(groups) + "," + tail
    return ("-" if neg else "") + ip + "." + fp


def pct(r) -> str:
    r = D(str(r))
    return f"{r.normalize():f}"


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
         "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n: int) -> str:
    return _ONES[n] if n < 20 else (_TENS[n // 10] + (" " + _ONES[n % 10] if n % 10 else ""))


def _three(n: int) -> str:
    h, r = divmod(n, 100)
    parts = []
    if h:
        parts.append(_ONES[h] + " Hundred")
    if r:
        parts.append(_two(r))
    return " ".join(parts)


def words_int(n: int) -> str:
    if n == 0:
        return "Zero"
    crore, n = divmod(n, 10_000_000)
    lakh, n = divmod(n, 100_000)
    thousand, n = divmod(n, 1000)
    parts = []
    if crore:
        parts.append(words_int(crore) + " Crore")
    if lakh:
        parts.append(_two(lakh) + " Lakh")
    if thousand:
        parts.append(_two(thousand) + " Thousand")
    if n:
        parts.append(_three(n))
    return " ".join(parts)


def amount_in_words(x: D) -> str:
    x = q2(x)
    rupees = int(x)
    paise = int((x - rupees) * 100)
    s = "Rupees " + words_int(rupees)
    if paise:
        s += " and " + _two(paise) + " Paise"
    return s + " Only"


def fmt_qty(q) -> str:
    return str(int(q)) if D(q) == D(q).to_integral_value() else f"{D(q):f}"


# =====================================================================================
# Build invoice dicts from the master data
# =====================================================================================

def primary_bank(vendor_id: str) -> dict:
    return next(b for b in BANK_ACCOUNTS if b["vendor_id"] == vendor_id and b["is_primary"])


def build_invoice(s: dict, by_key: dict) -> dict:
    if "base" in s:  # #4 = re-print of another sample with a different invoice number
        base = dict(by_key[s["base"]])
        base.update({k: v for k, v in s.items() if k in ("inv_no", "scan", "key", "file")})
        s = base
    vendor = s.get("vendor") or VENDOR_BY_ID[s["vendor_id"]]
    po = PO_BY_NUMBER.get(s["po"]) if s.get("po") else None
    lines = []
    if "explicit_lines" in s:
        for vid, hsn, qty, unit, rate in s["explicit_lines"]:
            it = item(vid, hsn)
            lines.append({"description": it["description"], "hsn": hsn, "qty": qty, "unit": unit, "rate": D(rate),
                          "gst_rate": it["gst_rate"]})
    else:
        for ln_no, qty in s["lines"]:
            pl = next(l for l in po["lines"] if l["line_no"] == ln_no)
            lines.append({"po_line_no": ln_no, "description": pl["description"], "hsn": pl["hsn"], "qty": qty,
                          "unit": pl["unit"], "rate": pl["rate"],
                          "gst_rate": item(po["vendor_id"], pl["hsn"])["gst_rate"]})
    for i, ln in enumerate(lines, 1):
        ln["sr"] = i
        ln["amount"] = q2(ln["rate"] * ln["qty"])
    rates = {ln["gst_rate"] for ln in lines}
    assert len(rates) == 1, f"{s['file']}: one GST rate per invoice"
    gst_rate = D(rates.pop())
    taxable = sum((ln["amount"] for ln in lines), D("0"))
    same_state = vendor["state_code"] == COMPANY["state_code"]
    tax_mode = s.get("tax_override") or ("CGST_SGST" if same_state else "IGST")
    cgst = sgst = igst = None
    if tax_mode == "IGST":
        igst = q2(taxable * gst_rate / 100)
        tax = igst
    else:
        cgst = q2(taxable * (gst_rate / 2) / 100)
        sgst = q2(taxable * (gst_rate / 2) / 100)
        tax = cgst + sgst
    bank = s.get("bank_override") or primary_bank(vendor["id"])
    return {
        **s,
        "vendor": vendor,
        "po_rec": po,
        "print_po": s.get("print_po", True),
        "due": s["date"] + timedelta(days=vendor["terms_days"]),
        "terms": f"{vendor['payment_terms']} days",
        "lines": lines,
        "gst_rate": gst_rate,
        "tax_mode": tax_mode,
        "taxable": taxable,
        "cgst": cgst, "sgst": sgst, "igst": igst, "tax": tax,
        "total": taxable + tax,
        "bank": bank,
    }


def tax_rows(inv) -> list[tuple[str, D]]:
    if inv["tax_mode"] == "IGST":
        return [(f"IGST @ {pct(inv['gst_rate'])}%", inv["igst"])]
    half = pct(inv["gst_rate"] / 2)
    return [(f"CGST @ {half}%", inv["cgst"]), (f"SGST @ {half}%", inv["sgst"])]


# =====================================================================================
# Assertions: every rule the deterministic pipeline checks
# =====================================================================================

def check_all(invoices: list[dict]) -> dict:
    # GSTINs
    assert validate_gstin(COMPANY["gstin"]) and COMPANY["gstin"][:2] == COMPANY["state_code"] == "27"
    for v in VENDORS + [FAKE_VENDOR]:
        assert validate_gstin(v["gstin"]), v["gstin"]
        assert v["gstin"][:2] == v["state_code"], v["gstin"]
    assert len({v["gstin"] for v in VENDORS}) == len(VENDORS)
    assert FAKE_VENDOR["gstin"] not in {v["gstin"] for v in VENDORS}
    assert any(v["state_code"] == "27" for v in VENDORS)
    for b in BANK_ACCOUNTS + [CHANGED_BANK_05, FAKE_BANK_06]:
        assert IFSC_RX.fullmatch(b["ifsc"]), b["ifsc"]
    on_record = {(b["account_number"], b["ifsc"]) for b in BANK_ACCOUNTS}
    assert (CHANGED_BANK_05["account_number"], CHANGED_BANK_05["ifsc"]) not in on_record
    assert CHANGED_BANK_05["account_number"] not in {b["account_number"] for b in BANK_ACCOUNTS}
    assert FAKE_BANK_06["account_number"] not in {b["account_number"] for b in BANK_ACCOUNTS}
    for v in VENDORS:
        assert sum(1 for b in BANK_ACCOUNTS if b["vendor_id"] == v["id"] and b["is_primary"]) == 1
        assert v["contact_email"].endswith("@example.com")

    # Vendor names pairwise < 0.80 (legal names and aliases)
    names = [(v["id"], normalize_vendor_name(n)) for v in VENDORS for n in [v["legal_name"], *v["aliases"]]]
    for i, (va, a) in enumerate(names):
        for vb, b in names[i + 1:]:
            if va != vb:
                assert similarity(a, b) < 0.80, (a, b, similarity(a, b))

    # Look-alike vendor (#6)
    fake_n = normalize_vendor_name(FAKE_VENDOR["legal_name"])
    sims = {}
    for v in VENDORS:
        sims[v["id"]] = max(similarity(fake_n, normalize_vendor_name(n)) for n in [v["legal_name"], *v["aliases"]])
    target = sims[LOOKALIKE_TARGET]
    assert 0.90 <= target <= 0.97, target
    assert target >= NAME_SIMILARITY_THRESHOLD
    for vid, sv in sims.items():
        if vid != LOOKALIKE_TARGET:
            assert sv < 0.85, (vid, sv)

    # PO structure
    for po in PURCHASE_ORDERS:
        v = VENDOR_BY_ID[po["vendor_id"]]
        hsns = [l["hsn"] for l in po["lines"]]
        assert len(set(hsns)) == len(hsns), po["po_number"]
        assert all(l["hsn"] for l in po["lines"])
        assert po["status"] == "open"
        for l in po["lines"]:
            assert item(v["id"], l["hsn"])["description"] == l["description"]
            assert l["qty_billed"] == 0
    assert [p["po_number"] for p in PURCHASE_ORDERS if p["payment_mode"] == "per_delivery"] == ["PO-1008"]
    for g in GRNS:
        po = PO_BY_NUMBER[g["po_number"]]
        assert po["po_date"] < g["received_date"]
        for ln, rec, acc in g["lines"]:
            assert acc <= rec
            assert any(l["line_no"] == ln for l in po["lines"])

    accepted = {}
    for g in GRNS:
        for ln, rec, acc in g["lines"]:
            accepted[(g["po_number"], ln)] = accepted.get((g["po_number"], ln), 0) + acc

    # Invoices
    norm_numbers = {}
    for inv in invoices:
        f = inv["file"]
        v = inv["vendor"]
        assert len(inv["inv_no"]) <= 16, f
        assert date(2026, 11, 1) <= inv["date"] <= date(2026, 11, 30) and inv["date"] <= TODAY, f
        assert (TODAY - inv["date"]).days <= 180
        assert normalize_vendor_name(v["legal_name"]) == normalize_vendor_name(v["legal_name"].replace(".", ""))
        for ln in inv["lines"]:
            assert ln["hsn"], f
            assert q2(ln["rate"] * ln["qty"]) == ln["amount"] == ln["rate"] * ln["qty"], f
            assert ln["gst_rate"] == inv["gst_rate"]
        assert sum((l["amount"] for l in inv["lines"]), D("0")) == inv["taxable"], f
        if inv["tax_mode"] == "IGST":
            assert inv["igst"] == q2(inv["taxable"] * inv["gst_rate"] / 100)
            assert inv["cgst"] is None and inv["sgst"] is None
        else:
            assert inv["cgst"] == inv["sgst"] == q2(inv["taxable"] * inv["gst_rate"] / 2 / 100)
        assert inv["total"] == inv["taxable"] + inv["tax"], f
        expected_mode = "CGST_SGST" if v["state_code"] == COMPANY["state_code"] else "IGST"
        if inv["key"] == "09":
            assert v["state_code"] == "27" and inv["tax_mode"] == "IGST"
        else:
            assert inv["tax_mode"] == expected_mode, f
        # Bank
        if inv["key"] in ("05", "06"):
            assert (inv["bank"]["account_number"], inv["bank"]["ifsc"]) not in on_record
        else:
            pb = primary_bank(v["id"])
            assert inv["bank"]["account_number"] == pb["account_number"] and inv["bank"]["ifsc"] == pb["ifsc"], f
        # PO printed on all but #7
        assert inv["print_po"] == (inv["key"] != "07"), f
        # 3-way match for the real vendors
        po = inv["po_rec"]
        if inv["key"] != "06":
            assert po["vendor_id"] == v["id"], f
            assert inv["date"] > po["po_date"]
            for ln in inv["lines"]:
                pl = next(l for l in po["lines"] if l["line_no"] == ln["po_line_no"])
                assert (ln["hsn"], ln["description"], ln["rate"], ln["unit"]) == (pl["hsn"], pl["description"], pl["rate"], pl["unit"])
                assert ln["qty"] <= pl["qty_ordered"] - pl["qty_billed"], f
                if inv["key"] != "08":
                    assert ln["qty"] <= accepted[(po["po_number"], pl["line_no"])], f
            grns = [g for g in GRNS if g["po_number"] == po["po_number"]]
            assert grns, f
            # the GRN(s) covering this invoice were received before it
            assert min(g["received_date"] for g in grns) < inv["date"], f
            for ln in inv["lines"]:
                item(v["id"], ln["hsn"])
        else:
            assert v["gstin"] not in {x["gstin"] for x in VENDORS}
        if inv["key"] not in ("10",):
            assert inv["total"] < D("300000"), f
        norm_numbers[inv["key"]] = (v["gstin"], normalize_invoice_number(inv["inv_no"]))

    # Sample-specific invariants
    by = {i["key"]: i for i in invoices}
    assert by["02"]["inv_no"] == "INV-0042" and norm_numbers["02"][1] == "42"
    assert norm_numbers["04"] == norm_numbers["02"]  # duplicate
    assert levenshtein(norm_numbers["03"][1], norm_numbers["02"][1]) >= 2
    assert (by["03"]["date"] - by["02"]["date"]).days == 10
    assert by["03"]["total"] == by["02"]["total"] and by["04"]["total"] == by["02"]["total"]
    g2, g3 = [g for g in GRNS if g["po_number"] == "PO-1002"]
    assert g2["received_date"] < by["02"]["date"] and g3["received_date"] < by["03"]["date"]
    assert PO_BY_NUMBER["PO-1002"]["lines"][0]["qty_ordered"] == 100
    others = [n for k, n in norm_numbers.items() if k != "04"]
    assert len(set(others)) == len(others)
    assert by["10"]["total"] == D("750000.00")
    p8 = by["08"]
    assert p8["po_rec"]["payment_mode"] == "per_delivery" and p8["lines"][0]["qty"] == 100
    assert accepted[("PO-1008", 1)] == 60
    approved8 = q2(60 * p8["lines"][0]["rate"] * (1 + p8["gst_rate"] / 100))
    assert approved8 < APPROVAL_LIMIT
    assert by["09"]["vendor"]["state_code"] == COMPANY["state_code"]
    return {"sims": sims, "fake_norm": fake_n, "approved8": approved8}


# =====================================================================================
# Drawing helpers
# =====================================================================================

def fit_size(text, font, size, max_w, min_size=6.0):
    while size > min_size and stringWidth(text, font, size) > max_w:
        size -= 0.25
    return size


def draw_table(c, data, col_widths, style_cmds, x, y_top):
    t = Table(data, colWidths=col_widths)
    t.setStyle(TableStyle(style_cmds))
    _, h = t.wrapOn(c, sum(col_widths), 2000)
    t.drawOn(c, x, y_top - h)
    return h


def para(text, font="Helvetica", size=8.5, color=colors.black, leading=None, align=TA_LEFT):
    st = ParagraphStyle("p", fontName=font, fontSize=size, leading=leading or size * 1.22, textColor=color, alignment=align)
    return Paragraph(text, st)


def signature(c, x, y, w, seed, color=HexColor("#1d2a6b")):
    rng = random.Random(seed)
    c.saveState()
    c.setStrokeColor(color)
    c.setLineWidth(1.1)
    p = c.beginPath()
    p.moveTo(x, y)
    cx = x
    for _ in range(5):
        step = w / 5
        p.curveTo(cx + step * 0.25, y + rng.uniform(6, 16), cx + step * 0.6, y - rng.uniform(4, 10), cx + step, y + rng.uniform(-2, 4))
        cx += step
    c.drawPath(p, stroke=1, fill=0)
    c.line(x + w * 0.1, y - 6, x + w * 0.85, y - 3)
    c.restoreState()


def fmt_date(d: date, style: str) -> str:
    if style == "A":
        return d.strftime("%d-%b-%Y")          # 04-Nov-2026
    if style == "B":
        return d.strftime("%d %b %Y")          # 05 Nov 2026
    if style == "C":
        return f"{d.day}-{d.strftime('%b-%Y')}"  # 10-Nov-2026
    if style == "D":
        return f"{d.day} {d.strftime('%B %Y')}"  # 18 November 2026
    return d.strftime("%b ") + f"{d.day}, {d.year}"  # Nov 24, 2026


def meta_rows(inv, style, po_label="PO No.") -> list[tuple[str, str]]:
    rows = [("Invoice No.", inv["inv_no"]), ("Invoice Date", fmt_date(inv["date"], style))]
    if inv["print_po"]:
        rows.append((po_label, inv["po"]))
    rows += [("Place of Supply", PLACE_OF_SUPPLY), ("Payment Terms", inv["terms"]), ("Due Date", fmt_date(inv["due"], style))]
    return rows


def vendor_name(inv):
    return inv["vendor"]["legal_name"]


def vendor_pan(inv):
    return inv["vendor"]["gstin"][2:12]


# =====================================================================================
# Layout A - Kaveri (green, circular monogram, boxed panels)
# =====================================================================================

def layout_a(c, inv):
    G, LG, DK, GR = HexColor("#1B6B4A"), HexColor("#EAF4EE"), HexColor("#1F2937"), HexColor("#5B6470")
    v = inv["vendor"]
    W = PAGE_W
    y = PAGE_H - M
    # Monogram
    c.setFillColor(G)
    c.circle(M + 25, y - 26, 25, fill=1, stroke=0)
    c.setStrokeColor(white)
    c.setLineWidth(1.2)
    c.circle(M + 25, y - 26, 20, fill=0, stroke=1)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 15)
    c.drawCentredString(M + 25, y - 31.5, v["logo"])
    # Vendor block
    tx = M + 62
    max_w = W - M - 150 - tx
    fs = fit_size(v["legal_name"], "Helvetica-Bold", 13, max_w)
    c.setFillColor(DK)
    c.setFont("Helvetica-Bold", fs)
    c.drawString(tx, y - 12, v["legal_name"])
    c.setFont("Helvetica", 8)
    c.setFillColor(GR)
    c.drawString(tx, y - 25, v["address_lines"][0] + ", " + v["address_lines"][1])
    c.drawString(tx, y - 36, f"GSTIN: {v['gstin']}    PAN: {vendor_pan(inv)}    State: {STATE_NAMES[v['state_code']]} ({v['state_code']})")
    c.drawString(tx, y - 47, f"Email: {v['contact_email']}    Ph: {v['contact_phone']}")
    # Title
    c.setFillColor(G)
    c.setFont("Helvetica-Bold", 19)
    c.drawRightString(W - M, y - 16, "TAX INVOICE")
    c.setFont("Helvetica", 7.5)
    c.setFillColor(GR)
    c.drawRightString(W - M, y - 28, "Original for Recipient")
    y -= 62
    c.setStrokeColor(G)
    c.setLineWidth(2)
    c.line(M, y, W - M, y)
    y -= 12

    # Panels
    pw = (W - 2 * M - 12) / 2
    ph = 92
    for px in (M, M + pw + 12):
        c.setFillColor(LG)
        c.roundRect(px, y - ph, pw, ph, 5, fill=1, stroke=0)
    c.setFillColor(G)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M + 10, y - 15, "BILL TO / SHIP TO")
    c.drawString(M + pw + 22, y - 15, "INVOICE DETAILS")
    c.setFillColor(DK)
    c.setFont("Helvetica-Bold", 9.5)
    c.drawString(M + 10, y - 30, COMPANY["legal_name"])
    c.setFont("Helvetica", 8.5)
    yy = y - 43
    for t in COMPANY["address_lines"] + [f"GSTIN: {COMPANY['gstin']}", "State: Maharashtra (27)"]:
        c.drawString(M + 10, yy, t)
        yy -= 11.5
    yy = y - 30
    for lab, val in meta_rows(inv, "A"):
        c.setFont("Helvetica", 8.5)
        c.setFillColor(GR)
        c.drawString(M + pw + 22, yy, lab)
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(M + pw + 110, yy, val)
        yy -= 11.2
    y -= ph + 14

    # Items
    hdr = ["Sr.", "Description of Goods", "HSN", "Qty", "Unit", "Rate (Rs.)", "Amount (Rs.)"]
    data = [hdr]
    for ln in inv["lines"]:
        data.append([str(ln["sr"]), para(ln["description"], size=8.5), ln["hsn"], fmt_qty(ln["qty"]), ln["unit"],
                     inr(ln["rate"]), inr(ln["amount"])])
    cw = [26, 207, 58, 42, 38, 74, 78]
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), G), ("TEXTCOLOR", (0, 0), (-1, 0), white),
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5), ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5),
        ("ALIGN", (3, 0), (-1, -1), "RIGHT"), ("ALIGN", (2, 0), (2, -1), "CENTER"), ("ALIGN", (4, 0), (4, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LINEBELOW", (0, 1), (-1, -1), 0.4, HexColor("#C9D8CF")),
        ("BOX", (0, 0), (-1, -1), 0.6, G), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]
    h = draw_table(c, data, cw, style, M, y)
    y -= h + 12

    # Totals (right) and words (left)
    tot = [["Taxable Value", inr(inv["taxable"])]] + [[a, inr(b)] for a, b in tax_rows(inv)] + [["Invoice Total (Rs.)", inr(inv["total"])]]
    tw = [120, 90]
    th = draw_table(c, tot, tw, [
        ("FONT", (0, 0), (-1, -2), "Helvetica", 9), ("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 10),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"), ("BACKGROUND", (0, -1), (-1, -1), G), ("TEXTCOLOR", (0, -1), (-1, -1), white),
        ("LINEBELOW", (0, 0), (-1, -2), 0.4, HexColor("#C9D8CF")), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ], W - M - sum(tw), y)
    c.setFillColor(GR)
    c.setFont("Helvetica-Bold", 8)
    c.drawString(M, y - 10, "Amount in words")
    p = para(amount_in_words(inv["total"]), "Helvetica-Oblique", 9, DK)
    p.wrapOn(c, 280, 100)
    p.drawOn(c, M, y - 14 - p.height)
    y -= max(th, 40) + 18

    # Bank + signature
    bh = 78
    c.setStrokeColor(G)
    c.setLineWidth(0.8)
    c.roundRect(M, y - bh, 290, bh, 4, fill=0, stroke=1)
    c.setFillColor(G)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M + 10, y - 14, "BANK DETAILS FOR NEFT / RTGS")
    b = inv["bank"]
    yy = y - 28
    for lab, val in [("Account Name", v["legal_name"]), ("Bank", f"{b['bank_name']}, {b['branch']}"),
                     ("Account No.", b["account_number"]), ("IFSC", b["ifsc"])]:
        c.setFillColor(GR)
        c.setFont("Helvetica", 8)
        c.drawString(M + 10, yy, lab)
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(M + 80, yy, val)
        yy -= 11.5
    sx = W - M - 200
    c.setFillColor(DK)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawRightString(W - M, y - 10, "For " + v["legal_name"])
    signature(c, sx + 60, y - 45, 110, seed=11)
    c.setStrokeColor(GR)
    c.setLineWidth(0.5)
    c.line(sx + 40, y - bh + 12, W - M, y - bh + 12)
    c.setFont("Helvetica", 8)
    c.setFillColor(GR)
    c.drawRightString(W - M, y - bh + 2, "Authorised Signatory")
    y -= bh + 22
    c.setFont("Helvetica", 7.5)
    c.drawString(M, y, "Declaration: We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.")
    c.drawString(M, y - 10, "Interest @ 18% p.a. will be charged on payments received after the due date. Subject to Bengaluru jurisdiction.")
    c.setFillColor(G)
    c.rect(0, 0, W, 6, fill=1, stroke=0)
    c.setFillColor(GR)
    c.setFont("Helvetica", 7)
    c.drawCentredString(W / 2, 14, "This is a computer generated invoice.")


# =====================================================================================
# Layout B - Bhavani (navy band, gold accent, grid strip, rate-before-qty table)
# =====================================================================================

def layout_b(c, inv):
    NV, GD, LT, DK, GR = HexColor("#1F2A44"), HexColor("#C9A227"), HexColor("#F2F4F8"), HexColor("#1A1A1A"), HexColor("#55606E")
    v = inv["vendor"]
    W = PAGE_W
    band = 96
    c.setFillColor(NV)
    c.rect(0, PAGE_H - band, W, band, fill=1, stroke=0)
    c.setFillColor(GD)
    c.rect(0, PAGE_H - band - 4, W, 4, fill=1, stroke=0)
    # Logo: gold square with B
    c.setFillColor(GD)
    c.rect(M, PAGE_H - 74, 44, 44, fill=1, stroke=0)
    c.setFillColor(NV)
    c.setFont("Times-Bold", 30)
    c.drawCentredString(M + 22, PAGE_H - 63, v["logo"])
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 15)
    c.drawString(M + 56, PAGE_H - 40, v["legal_name"].upper())
    c.setFont("Helvetica", 8)
    c.drawString(M + 56, PAGE_H - 53, v["address"])
    c.drawString(M + 56, PAGE_H - 64, f"GSTIN {v['gstin']}  |  {v['contact_email']}  |  {v['contact_phone']}")
    c.setFillColor(GD)
    c.setFont("Helvetica", 7.5)
    c.drawString(M + 56, PAGE_H - 76, "Ferrous & SG Iron Castings  -  Since 1998")
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 20)
    c.drawRightString(W - M, PAGE_H - 40, "TAX INVOICE")
    c.setFont("Helvetica", 8)
    c.drawRightString(W - M, PAGE_H - 53, "Original for Recipient")

    y = PAGE_H - band - 20
    # Three columns: Billed To | Shipped To | Invoice details grid
    cw3 = (W - 2 * M) / 3
    c.setFillColor(NV)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M, y, "BILLED TO")
    c.drawString(M + cw3, y, "SHIPPED TO")
    for i, x in enumerate((M, M + cw3)):
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(x, y - 14, COMPANY["legal_name"])
        c.setFont("Helvetica", 8)
        yy = y - 26
        for t in COMPANY["address_lines"] + ([f"GSTIN: {COMPANY['gstin']}", "State Code: 27"] if i == 0 else ["Stores, Gate No. 2"]):
            c.drawString(x, yy, t)
            yy -= 10.5
    rows = [[a, b] for a, b in meta_rows(inv, "B", po_label="Purchase Order")]
    draw_table(c, rows, [70, cw3 - 70], [
        ("FONT", (0, 0), (0, -1), "Helvetica", 7.8), ("FONT", (1, 0), (1, -1), "Helvetica-Bold", 7.8),
        ("TEXTCOLOR", (0, 0), (0, -1), GR), ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#C5CBD6")),
        ("BACKGROUND", (0, 0), (0, -1), LT), ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ], M + 2 * cw3, y + 8)
    y -= 98

    data = [["#", "Item & Description", "HSN/SAC", "Rate", "Qty", "UOM", "Amount"]]
    for ln in inv["lines"]:
        data.append([str(ln["sr"]), para(ln["description"], size=8.5), ln["hsn"], inr(ln["rate"]), fmt_qty(ln["qty"]), ln["unit"], inr(ln["amount"])])
    for _ in range(max(0, 4 - len(inv["lines"]))):
        data.append([""] * 7)
    cw = [22, 215, 60, 70, 45, 38, 73]
    h = draw_table(c, data, cw, [
        ("BACKGROUND", (0, 0), (-1, 0), NV), ("TEXTCOLOR", (0, 0), (-1, 0), white),
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5), ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5),
        ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#AEB6C4")), ("ALIGN", (3, 0), (4, -1), "RIGHT"), ("ALIGN", (6, 0), (6, -1), "RIGHT"),
        ("ALIGN", (2, 0), (2, -1), "CENTER"), ("ALIGN", (5, 0), (5, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, LT]), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ], M, y)
    y -= h + 14

    # Left: words + bank; right: totals
    lw = 290
    c.setFillColor(NV)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M, y - 8, "TOTAL IN WORDS")
    p = para(amount_in_words(inv["total"]), "Helvetica", 8.5, DK)
    p.wrapOn(c, lw, 60)
    p.drawOn(c, M, y - 12 - p.height)
    tot = [["Sub Total", inr(inv["taxable"])]] + [[a, inr(b)] for a, b in tax_rows(inv)]
    tw = [125, 88]
    th = draw_table(c, tot, tw, [
        ("FONT", (0, 0), (-1, -1), "Helvetica", 9), ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("BACKGROUND", (0, 0), (-1, -1), LT), ("LINEBELOW", (0, 0), (-1, -1), 0.4, white),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ], W - M - sum(tw), y)
    c.setFillColor(NV)
    c.rect(W - M - sum(tw), y - th - 24, sum(tw), 24, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 9.5)
    c.drawString(W - M - sum(tw) + 6, y - th - 16, "Total Amount Payable")
    c.drawRightString(W - M - 6, y - th - 16, "INR " + inr(inv["total"]))
    y -= th + 40

    b = inv["bank"]
    c.setFillColor(NV)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M, y, "PAYMENT DETAILS")
    c.setStrokeColor(GD)
    c.setLineWidth(1.5)
    c.line(M, y - 4, M + 90, y - 4)
    yy = y - 18
    for lab, val in [("Beneficiary", v["legal_name"]), ("Bank / Branch", f"{b['bank_name']} - {b['branch']}"),
                     ("A/c Number", b["account_number"]), ("IFSC Code", b["ifsc"])]:
        c.setFillColor(GR)
        c.setFont("Helvetica", 8)
        c.drawString(M, yy, lab)
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(M + 72, yy, val)
        yy -= 11
    c.setFillColor(NV)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M, yy - 10, "TERMS & CONDITIONS")
    c.setFillColor(GR)
    c.setFont("Helvetica", 7.5)
    for i, t in enumerate(["1. Goods once dispatched will not be taken back.",
                           "2. Interest @ 18% p.a. on overdue payments.",
                           "3. Subject to Ahmedabad jurisdiction only."]):
        c.drawString(M, yy - 22 - i * 9.5, t)
    sx = W - M - 190
    c.setFillColor(DK)
    c.setFont("Helvetica", 8)
    c.drawString(sx, y, "For " + v["legal_name"])
    signature(c, sx + 20, y - 38, 120, seed=22, color=HexColor("#0b1d5a"))
    c.setStrokeColor(GR)
    c.setLineWidth(0.5)
    c.line(sx, y - 62, W - M, y - 62)
    c.setFont("Helvetica-Bold", 8)
    c.drawString(sx, y - 73, "Authorised Signatory")
    c.setFillColor(NV)
    c.rect(0, 0, W, 22, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Helvetica", 7.5)
    c.drawCentredString(W / 2, 8, f"{v['legal_name']}  -  {v['address']}  -  CIN U27100GJ1998PTC034417")


# =====================================================================================
# Layout C - Nilgiri (Tally-style ruled grid, Times, maroon)
# =====================================================================================

def layout_c(c, inv):
    MR, DK, GR = HexColor("#7A1F2B"), HexColor("#111111"), HexColor("#444444")
    v = inv["vendor"]
    W = PAGE_W
    L, R = M, W - M
    top = PAGE_H - M
    c.setFillColor(DK)
    c.setFont("Times-Bold", 14)
    c.drawCentredString(W / 2, top - 4, "TAX INVOICE")
    c.setFont("Times-Italic", 8)
    c.drawRightString(R, top - 4, "(ORIGINAL FOR RECIPIENT)")
    y = top - 12
    box_top = y
    c.setStrokeColor(DK)
    c.setLineWidth(0.8)
    mid = L + (R - L) * 0.5
    # Seller block
    sh = 92
    c.setFillColor(MR)
    c.setFont("Times-Bold", 13)
    c.drawString(L + 6, y - 16, v["legal_name"])
    c.setFillColor(DK)
    c.setFont("Times-Roman", 9)
    yy = y - 29
    for t in v["address_lines"] + [f"GSTIN/UIN: {v['gstin']}", f"State Name: {STATE_NAMES[v['state_code']]}, Code: {v['state_code']}",
                                   f"E-Mail: {v['contact_email']}"]:
        c.drawString(L + 6, yy, t)
        yy -= 11
    # Right grid
    cells = [("Invoice No.", inv["inv_no"]), ("Dated", fmt_date(inv["date"], "C"))]
    if inv["print_po"]:
        cells += [("Buyer's Order No. (PO)", inv["po"]), ("PO Dated", fmt_date(inv["po_rec"]["po_date"], "C"))]
    else:
        cells += [("Delivery Note", "-"), ("Delivery Note Date", "-")]
    cells += [("Mode/Terms of Payment", inv["terms"]), ("Due Date", fmt_date(inv["due"], "C")),
              ("Place of Supply", PLACE_OF_SUPPLY), ("Reverse Charge", "No")]
    rh = sh / 4
    cwid = (R - mid) / 2
    for i, (lab, val) in enumerate(cells):
        r, k = divmod(i, 2)
        cx, cy = mid + k * cwid, y - r * rh
        c.rect(cx, cy - rh, cwid, rh, fill=0, stroke=1)
        c.setFont("Times-Roman", 7.5)
        c.setFillColor(GR)
        c.drawString(cx + 4, cy - 9, lab)
        c.setFont("Times-Bold", 9.5)
        c.setFillColor(DK)
        c.drawString(cx + 4, cy - 20, val)
    y -= sh
    c.line(L, y, mid, y)
    # Buyer block
    bh = 76
    c.setFont("Times-Roman", 8)
    c.setFillColor(GR)
    c.drawString(L + 6, y - 10, "Buyer (Bill to) / Consignee (Ship to)")
    c.setFont("Times-Bold", 10.5)
    c.setFillColor(DK)
    c.drawString(L + 6, y - 23, COMPANY["legal_name"])
    c.setFont("Times-Roman", 9)
    yy = y - 34
    for t in COMPANY["address_lines"] + [f"GSTIN/UIN: {COMPANY['gstin']}", "State Name: Maharashtra, Code: 27"]:
        c.drawString(L + 6, yy, t)
        yy -= 11
    c.setFont("Times-Roman", 8)
    c.setFillColor(GR)
    c.drawString(mid + 6, y - 10, "Dispatched through")
    c.drawString(mid + 6, y - 36, "Terms of Delivery")
    c.setFont("Times-Bold", 9.5)
    c.setFillColor(DK)
    c.drawString(mid + 6, y - 22, "Road - Transporter")
    c.drawString(mid + 6, y - 48, "Door delivery, freight inclusive")
    c.line(mid, y, mid, y - bh)
    y -= bh
    c.line(L, y, R, y)

    # Items: vertical rules only
    data = [["Sl\nNo.", "Description of Goods", "HSN/SAC", "Quantity", "Rate", "per", "Amount"]]
    for ln in inv["lines"]:
        data.append([str(ln["sr"]), para(f"<b>{ln['description']}</b>", "Times-Roman", 9.5), ln["hsn"],
                     f"{fmt_qty(ln['qty'])} {ln['unit']}", inr(ln["rate"]), ln["unit"], inr(ln["amount"])])
    filler = 6 - len(inv["lines"])
    for _ in range(max(0, filler)):
        data.append([""] * 7)
    data.append(["", "Total", "", "", "", "", inr(inv["taxable"])])
    cw = [26, 214, 58, 62, 64, 30, (R - L) - 454]
    h = draw_table(c, data, cw, [
        ("FONT", (0, 0), (-1, 0), "Times-Bold", 9), ("FONT", (0, 1), (-1, -1), "Times-Roman", 9.5),
        ("FONT", (0, -1), (-1, -1), "Times-Bold", 9.5), ("ALIGN", (1, -1), (1, -1), "RIGHT"),
        ("LINEAFTER", (0, 0), (-2, -1), 0.6, DK), ("LINEBELOW", (0, 0), (-1, 0), 0.6, DK), ("LINEABOVE", (0, -1), (-1, -1), 0.6, DK),
        ("ALIGN", (3, 0), (4, -1), "RIGHT"), ("ALIGN", (6, 0), (6, -1), "RIGHT"), ("ALIGN", (2, 0), (2, -1), "CENTER"),
        ("ALIGN", (0, 0), (0, -1), "CENTER"), ("ALIGN", (5, 0), (5, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 1), (-1, -2), 4), ("BOTTOMPADDING", (0, 1), (-1, -2), 4),
    ], L, y)
    y -= h
    c.line(L, y, R, y)
    # Tax summary
    line_tax = [q2(ln["amount"] * inv["gst_rate"] / 100) for ln in inv["lines"]]
    exact = sum(line_tax, D("0")) == inv["tax"]  # only print per-HSN tax when it adds up to the total exactly
    if inv["tax_mode"] == "IGST":
        hdr = ["HSN/SAC", "Taxable Value", "IGST Rate", "IGST Amount", "Total Tax Amount"]
        by_hsn = [[ln["hsn"], inr(ln["amount"]), f"{pct(inv['gst_rate'])}%", inr(t) if exact else "", inr(t) if exact else ""]
                  for ln, t in zip(inv["lines"], line_tax)]
        summ = [hdr] + by_hsn + [["Total", inr(inv["taxable"]), f"{pct(inv['gst_rate'])}%", inr(inv["igst"]), inr(inv["tax"])]]
    else:
        hdr = ["HSN/SAC", "Taxable Value", "CGST", "SGST", "Total Tax Amount"]
        by_hsn = [[ln["hsn"], inr(ln["amount"]), "", "", ""] for ln in inv["lines"]]
        summ = [hdr] + by_hsn + [["Total", inr(inv["taxable"]), inr(inv["cgst"]), inr(inv["sgst"]), inr(inv["tax"])]]
    cw2 = [110, 110, 90, 100, (R - L) - 410]
    c.setFont("Times-Roman", 8)
    c.setFillColor(GR)
    c.drawString(L + 6, y - 11, "Tax summary (HSN-wise)")
    h2 = draw_table(c, summ, cw2, [
        ("FONT", (0, 0), (-1, 0), "Times-Bold", 8.5), ("FONT", (0, 1), (-1, -1), "Times-Roman", 9),
        ("FONT", (0, -1), (-1, -1), "Times-Bold", 9), ("GRID", (0, 0), (-1, -1), 0.5, DK), ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ], L, y - 15)
    y -= h2 + 15
    c.line(L, y, R, y)
    # Grand total bar
    c.setFillColor(HexColor("#F6ECEE"))
    c.rect(L, y - 22, R - L, 22, fill=1, stroke=0)
    c.setFillColor(DK)
    c.setFont("Times-Bold", 10)
    tl = tax_rows(inv)
    c.drawString(L + 6, y - 15, "Taxable " + inr(inv["taxable"]) + "  +  " + "  +  ".join(f"{a} {inr(b)}" for a, b in tl))
    c.setFillColor(MR)
    c.setFont("Times-Bold", 11.5)
    c.drawRightString(R - 6, y - 15, "Grand Total  Rs. " + inr(inv["total"]))
    y -= 22
    c.setStrokeColor(DK)
    c.line(L, y, R, y)
    c.setFillColor(GR)
    c.setFont("Times-Roman", 8)
    c.drawString(L + 6, y - 11, "Amount Chargeable (in words)")
    c.setFillColor(DK)
    c.setFont("Times-Bold", 9.5)
    c.drawString(L + 6, y - 23, "INR " + amount_in_words(inv["total"]).replace("Rupees ", ""))
    c.setFillColor(GR)
    c.setFont("Times-Roman", 8)
    c.drawString(L + 6, y - 36, "Tax Amount (in words): INR " + amount_in_words(inv["tax"]).replace("Rupees ", ""))
    y -= 44
    c.line(L, y, R, y)
    # Bank + declaration | signature
    fh = 104
    c.line(mid, y, mid, y - fh)
    b = inv["bank"]
    c.setFont("Times-Bold", 9)
    c.drawString(L + 6, y - 12, "Company's Bank Details")
    yy = y - 25
    for lab, val in [("Bank Name", f"{b['bank_name']}"), ("A/c No.", b["account_number"]),
                     ("Branch", b["branch"]), ("IFS Code", b["ifsc"])]:
        c.setFont("Times-Roman", 9)
        c.drawString(L + 6, yy, lab)
        c.setFont("Times-Bold", 9)
        c.drawString(L + 70, yy, ": " + val)
        yy -= 11
    c.setFont("Times-Italic", 7.5)
    c.drawString(L + 6, yy - 6, "Declaration: We declare that this invoice shows the actual price")
    c.drawString(L + 6, yy - 15, "of the goods described and that all particulars are true and correct.")
    c.setFont("Times-Bold", 9)
    c.drawRightString(R - 6, y - 12, "for " + v["legal_name"])
    signature(c, mid + 90, y - 52, 110, seed=33, color=HexColor("#2a2a7a"))
    c.setFont("Times-Roman", 9)
    c.drawRightString(R - 6, y - fh + 8, "Authorised Signatory")
    y -= fh
    c.setLineWidth(1)
    c.rect(L, y, R - L, box_top - y, fill=0, stroke=1)
    c.setFont("Times-Roman", 7.5)
    c.setFillColor(GR)
    c.drawCentredString(W / 2, y - 12, "SUBJECT TO COIMBATORE JURISDICTION    -    This is a Computer Generated Invoice")


# =====================================================================================
# Layout D - Purandar (hexagon nut logo, charcoal + orange, striped table)
# =====================================================================================

def layout_d(c, inv):
    CH, OR, LO, GR = HexColor("#2E2E2E"), HexColor("#E8711A"), HexColor("#FFF3E8"), HexColor("#6B6B6B")
    v = inv["vendor"]
    W = PAGE_W
    y = PAGE_H - M
    # Hexagon logo
    import math
    cx, cy, r = M + 26, y - 26, 26
    p = c.beginPath()
    for k in range(6):
        a = math.radians(60 * k + 30)
        (p.moveTo if k == 0 else p.lineTo)(cx + r * math.cos(a), cy + r * math.sin(a))
    p.close()
    c.setFillColor(OR)
    c.drawPath(p, fill=1, stroke=0)
    c.setFillColor(white)
    c.circle(cx, cy, 11, fill=1, stroke=0)
    c.setFillColor(CH)
    c.setFont("Helvetica-Bold", 10)
    c.drawCentredString(cx, cy - 3.5, v["logo"])
    c.setFillColor(CH)
    c.setFont("Helvetica-Bold", 16)
    c.drawString(M + 62, y - 14, v["legal_name"])
    c.setFillColor(OR)
    c.setFont("Helvetica-Oblique", 8.5)
    c.drawString(M + 62, y - 26, "Precision Industrial Fasteners")
    c.setFillColor(GR)
    c.setFont("Helvetica", 8)
    c.drawString(M + 62, y - 38, v["address"])
    c.drawString(M + 62, y - 49, f"{v['contact_phone']}  |  {v['contact_email']}")
    # Title
    c.setFillColor(CH)
    c.setFont("Helvetica-Bold", 24)
    c.drawRightString(W - M, y - 20, "TAX INVOICE")
    c.setFillColor(OR)
    c.rect(W - M - 150, y - 30, 150, 4, fill=1, stroke=0)
    y -= 70

    # Info strip: 4 columns x 2 rows, orange top border
    cells = [("Invoice No.", inv["inv_no"]), ("Invoice Date", fmt_date(inv["date"], "D"))]
    if inv["print_po"]:
        cells.append(("PO Reference", inv["po"]))
    cells += [("Due Date", fmt_date(inv["due"], "D")), ("Place of Supply", PLACE_OF_SUPPLY), ("Payment Terms", inv["terms"]),
              ("Supplier GSTIN", v["gstin"]), ("Supplier State", f"{STATE_NAMES[v['state_code']]} ({v['state_code']})")]
    colw = (W - 2 * M) / 4
    c.setFillColor(OR)
    c.rect(M, y, W - 2 * M, 2.5, fill=1, stroke=0)
    for i, (lab, val) in enumerate(cells):
        r, k = divmod(i, 4)
        x = M + k * colw
        yy = y - 13 - r * 28
        c.setFillColor(GR)
        c.setFont("Helvetica", 7.5)
        c.drawString(x + 2, yy, lab.upper())
        c.setFillColor(CH)
        c.setFont("Helvetica-Bold", 9.5)
        c.drawString(x + 2, yy - 12, val)
    y -= 66
    c.setStrokeColor(HexColor("#DDDDDD"))
    c.setLineWidth(0.6)
    c.line(M, y, W - M, y)
    y -= 14
    c.setFillColor(OR)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M, y, "BILLED TO")
    c.setFillColor(CH)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(M, y - 14, COMPANY["legal_name"])
    c.setFont("Helvetica", 8.5)
    c.setFillColor(GR)
    c.drawString(M, y - 26, COMPANY["address"])
    c.drawString(M, y - 37, f"GSTIN: {COMPANY['gstin']}   |   State: Maharashtra (27)")
    y -= 52

    data = [["S.No", "HSN Code", "Description", "Qty", "Unit", "Unit Price (Rs.)", "Line Total (Rs.)"]]
    for ln in inv["lines"]:
        data.append([str(ln["sr"]), ln["hsn"], para(ln["description"], size=9), fmt_qty(ln["qty"]), ln["unit"], inr(ln["rate"]), inr(ln["amount"])])
    cw = [32, 62, 196, 40, 38, 77, 78]
    h = draw_table(c, data, cw, [
        ("BACKGROUND", (0, 0), (-1, 0), CH), ("TEXTCOLOR", (0, 0), (-1, 0), white),
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5), ("FONT", (0, 1), (-1, -1), "Helvetica", 9),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, LO]), ("ALIGN", (3, 0), (3, -1), "RIGHT"),
        ("ALIGN", (5, 0), (-1, -1), "RIGHT"), ("ALIGN", (0, 0), (0, -1), "CENTER"), ("ALIGN", (4, 0), (4, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LINEBELOW", (0, -1), (-1, -1), 1.2, OR),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ], M, y)
    y -= h + 14

    tot = [["Sub-total (taxable value)", inr(inv["taxable"])]] + [[a, inr(b)] for a, b in tax_rows(inv)]
    tw = [140, 90]
    th = draw_table(c, tot, tw, [
        ("FONT", (0, 0), (-1, -1), "Helvetica", 9), ("ALIGN", (1, 0), (1, -1), "RIGHT"), ("TEXTCOLOR", (0, 0), (0, -1), GR),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ], W - M - sum(tw), y)
    c.setFillColor(OR)
    c.rect(W - M - sum(tw), y - th - 26, sum(tw), 24, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(W - M - sum(tw) + 6, y - th - 17, "GRAND TOTAL")
    c.drawRightString(W - M - 6, y - th - 17, "Rs. " + inr(inv["total"]))
    c.setFillColor(GR)
    c.setFont("Helvetica", 7.5)
    c.drawString(M, y - 6, "AMOUNT IN WORDS")
    pw = para(amount_in_words(inv["total"]), "Helvetica-Bold", 9, CH)
    pw.wrapOn(c, 270, 60)
    pw.drawOn(c, M, y - 10 - pw.height)
    y -= th + 50

    # Bank box with orange left border
    b = inv["bank"]
    bh = 64
    c.setFillColor(HexColor("#F7F7F7"))
    c.rect(M, y - bh, 280, bh, fill=1, stroke=0)
    c.setFillColor(OR)
    c.rect(M, y - bh, 4, bh, fill=1, stroke=0)
    c.setFillColor(CH)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M + 12, y - 13, "Remit to")
    c.setFont("Helvetica", 8.5)
    c.drawString(M + 12, y - 26, f"{v['legal_name']}  -  {b['bank_name']}, {b['branch']}")
    c.drawString(M + 12, y - 39, f"Account No: {b['account_number']}")
    c.drawString(M + 12, y - 52, f"IFSC: {b['ifsc']}")
    sx = W - M - 180
    c.setFont("Helvetica", 8)
    c.drawString(sx, y - 6, "For " + v["legal_name"])
    signature(c, sx + 15, y - 36, 115, seed=44, color=HexColor("#203080"))
    c.setStrokeColor(CH)
    c.setLineWidth(0.5)
    c.line(sx, y - bh + 6, W - M, y - bh + 6)
    c.setFont("Helvetica-Bold", 8)
    c.drawString(sx, y - bh - 5, "Authorised Signatory")
    y -= bh + 28
    c.setFillColor(GR)
    c.setFont("Helvetica", 7.5)
    c.drawString(M, y, "E. & O.E.  Goods remain our property until paid in full. Material test certificates supplied with each lot.")
    c.drawString(M, y - 10, "Subject to Nashik jurisdiction.  Certified that the particulars given above are true and correct.")
    c.setFillColor(CH)
    c.rect(0, 0, W, 8, fill=1, stroke=0)
    c.setFillColor(OR)
    c.rect(0, 8, W, 2, fill=1, stroke=0)


# =====================================================================================
# Layout E - Raisina (minimal modern, teal triangle mark, no vertical rules)
# =====================================================================================

def layout_e(c, inv):
    TL, LTL, DK, GR = HexColor("#0F766E"), HexColor("#E6F2F1"), HexColor("#111827"), HexColor("#6B7280")
    v = inv["vendor"]
    W = PAGE_W
    y = PAGE_H - M - 4
    # Triangle mark
    p = c.beginPath()
    p.moveTo(M, y - 40)
    p.lineTo(M + 23, y)
    p.lineTo(M + 46, y - 40)
    p.close()
    c.setFillColor(TL)
    c.drawPath(p, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 15)
    c.drawCentredString(M + 23, y - 34, v["logo"])
    c.setFillColor(TL)
    c.setFont("Helvetica-Bold", 12)
    c.drawString(M + 56, y - 15, v["legal_name"].upper())
    c.setFillColor(GR)
    c.setFont("Helvetica", 8)
    c.drawString(M + 56, y - 28, "Personal protective equipment  -  Industrial safety")
    c.setFillColor(TL)
    c.setFont("Helvetica", 26)
    c.drawRightString(W - M, y - 20, "Tax Invoice")
    c.setFillColor(GR)
    c.setFont("Helvetica", 8.5)
    c.drawRightString(W - M, y - 34, f"No. {inv['inv_no']}   -   {fmt_date(inv['date'], 'E')}")
    y -= 60
    c.setStrokeColor(TL)
    c.setLineWidth(0.8)
    c.line(M, y, W - M, y)
    y -= 16

    colw = (W - 2 * M) / 3
    heads = ["FROM", "BILL TO", "DETAILS"]
    for i, hd in enumerate(heads):
        c.setFillColor(TL)
        c.setFont("Helvetica-Bold", 7.5)
        c.drawString(M + i * colw, y, hd)
    def block(x, lines, first_bold=True):
        yy = y - 13
        for j, t in enumerate(lines):
            c.setFillColor(DK if j == 0 else GR)
            c.setFont("Helvetica-Bold" if (j == 0 and first_bold) else "Helvetica", 8.5 if j == 0 else 8)
            c.drawString(x, yy, t)
            yy -= 11
    vn = v["legal_name"]
    block(M, [vn] + v["address_lines"] + [f"GSTIN {v['gstin']}", f"PAN {vendor_pan(inv)}", v["contact_email"]])
    block(M + colw, [COMPANY["legal_name"]] + COMPANY["address_lines"] + [f"GSTIN {COMPANY['gstin']}", "State: Maharashtra (27)"])
    rows = []
    if inv["print_po"]:
        rows.append(("PO Number", inv["po"]))
    rows += [("Invoice No.", inv["inv_no"]), ("Invoice Date", fmt_date(inv["date"], "E")), ("Place of Supply", PLACE_OF_SUPPLY),
             ("Terms", inv["terms"]), ("Due Date", fmt_date(inv["due"], "E"))]
    yy = y - 13
    for lab, val in rows:
        c.setFillColor(GR)
        c.setFont("Helvetica", 8)
        c.drawString(M + 2 * colw, yy, lab)
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(M + 2 * colw + 66, yy, val)
        yy -= 11
    y -= 90

    data = [["Description", "HSN", "Qty", "UOM", "Rate", "Amount"]]
    for ln in inv["lines"]:
        data.append([para(ln["description"], size=9, color=DK), ln["hsn"], fmt_qty(ln["qty"]), ln["unit"], inr(ln["rate"]), inr(ln["amount"])])
    cw = [222, 66, 46, 44, 70, 75]
    h = draw_table(c, data, cw, [
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8), ("TEXTCOLOR", (0, 0), (-1, 0), TL),
        ("FONT", (0, 1), (-1, -1), "Helvetica", 9), ("LINEBELOW", (0, 0), (-1, 0), 1, TL),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, HexColor("#E5E7EB")), ("ALIGN", (2, 0), (2, -1), "RIGHT"),
        ("ALIGN", (4, 0), (-1, -1), "RIGHT"), ("ALIGN", (1, 0), (1, -1), "CENTER"), ("ALIGN", (3, 0), (3, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (0, -1), 0),
    ], M, y)
    y -= h + 16

    tx = W - M - 185
    rows = [("Taxable value", inv["taxable"])] + tax_rows(inv)
    yy = y
    for lab, val in rows:
        c.setFillColor(GR)
        c.setFont("Helvetica", 9)
        c.drawString(tx, yy, lab)
        c.setFillColor(DK)
        c.drawRightString(W - M, yy, inr(val))
        yy -= 15
    c.setStrokeColor(TL)
    c.line(tx, yy + 6, W - M, yy + 6)
    c.setFillColor(TL)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(tx, yy - 10, "Total (INR)")
    c.setFont("Helvetica-Bold", 15)
    c.drawRightString(W - M, yy - 11, inr(inv["total"]))
    c.setFillColor(GR)
    c.setFont("Helvetica", 7.5)
    c.drawString(M, y, "Amount in words")
    pw = para(amount_in_words(inv["total"]), "Helvetica", 9, DK)
    pw.wrapOn(c, 250, 60)
    pw.drawOn(c, M, y - 4 - pw.height)
    y = yy - 40

    b = inv["bank"]
    c.setFillColor(LTL)
    c.roundRect(M, y - 70, W - 2 * M, 70, 8, fill=1, stroke=0)
    c.setFillColor(TL)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(M + 14, y - 16, "Payment details")
    items = [("Account name", v["legal_name"]), ("Bank", f"{b['bank_name']}, {b['branch']}"),
             ("Account number", b["account_number"]), ("IFSC", b["ifsc"])]
    for k, (lab, val) in enumerate(items):
        col, row = divmod(k, 2)
        x = M + 14 + col * 330
        yy = y - 32 - row * 20
        c.setFillColor(GR)
        c.setFont("Helvetica", 7.5)
        c.drawString(x, yy, lab)
        c.setFillColor(DK)
        c.setFont("Helvetica-Bold", 9)
        c.drawString(x + (72 if col == 0 else 82), yy, val)
    y -= 100
    c.setFillColor(GR)
    c.setFont("Helvetica", 8)
    c.drawRightString(W - M, y, "For " + v["legal_name"])
    signature(c, W - M - 140, y - 32, 115, seed=55, color=HexColor("#123f8c"))
    c.setStrokeColor(HexColor("#D1D5DB"))
    c.line(W - M - 170, y - 50, W - M, y - 50)
    c.setFillColor(DK)
    c.setFont("Helvetica-Bold", 8)
    c.drawRightString(W - M, y - 61, "Authorised Signatory")
    c.setFillColor(GR)
    c.setFont("Helvetica", 7.5)
    c.drawString(M, y - 40, "Thank you for your business.")
    c.drawString(M, y - 50, "Goods supplied as per IS standards. Subject to Delhi jurisdiction.")
    c.drawCentredString(W / 2, M - 10, f"{v['legal_name']}  -  {v['address']}  -  {v['contact_phone']}")


LAYOUTS = {"A": layout_a, "B": layout_b, "C": layout_c, "D": layout_d, "E": layout_e}

# =====================================================================================
# PDF output
# =====================================================================================

def render_text_pdf(inv) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4, invariant=1, pageCompression=1)
    c.setTitle(f"Tax Invoice {inv['inv_no']}")
    c.setAuthor(inv["vendor"]["legal_name"])
    c.setCreator("Invoice generator")
    LAYOUTS[inv["vendor"]["layout"]](c, inv)
    c.showPage()
    c.save()
    return buf.getvalue()


def scanify(pdf_bytes: bytes, style: dict) -> Image.Image:
    """Rasterise page 1 and make it look scanned / photographed. Returns an RGB image."""
    rng = np.random.default_rng(style["seed"])
    dpi = style["dpi"]
    doc = pdfium.PdfDocument(pdf_bytes)
    img = doc[0].render(scale=dpi / 72).to_pil().convert("L")
    doc.close()
    img = img.filter(ImageFilter.GaussianBlur(style["blur"]))
    ink = np.asarray(img).astype(np.float32) / 255.0  # 1 = paper, 0 = ink
    # Slightly lighten/thicken ink like a toner copy
    ink = np.clip(ink * 1.04 - 0.02, 0, 1)
    h, w = ink.shape
    paper = np.array([246, 240, 222], dtype=np.float32) if not style["photo"] else np.array([240, 236, 226], dtype=np.float32)
    toner = np.array([38, 36, 42], dtype=np.float32)
    rgb = ink[..., None] * paper + (1 - ink[..., None]) * toner
    # Uneven brightness: smooth low-frequency field
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xx /= w
    yy /= h
    if style["photo"]:
        light = 1.0 - 0.16 * (xx - 0.25) ** 2 - 0.22 * (yy - 0.3) ** 2 - 0.06 * xx
    else:
        light = 1.0 - 0.05 * xx - 0.04 * yy + 0.015 * np.sin(yy * 9.0)
        light -= 0.10 * np.exp(-xx * 40)  # scanner-lid shadow on the left edge
    rgb *= light[..., None]
    rgb += rng.normal(0, style["noise"], size=(h, w, 1)).astype(np.float32)
    rgb += rng.normal(0, style["noise"] * 0.25, size=(h, w, 3)).astype(np.float32)
    page = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")

    if style["photo"]:
        # Page lying on a desk: shrink, rotate, dark surface around it, vignette
        bg_col = (92, 84, 76)
        scale = 0.93
        page = page.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
        page = page.rotate(style["angle"], resample=Image.BICUBIC, expand=True, fillcolor=bg_col)
        out = Image.new("RGB", (w, h), bg_col)
        out.paste(page, ((w - page.width) // 2 + 6, (h - page.height) // 2 - 4))
        arr = np.asarray(out).astype(np.float32)
        vy, vx = np.mgrid[0:h, 0:w].astype(np.float32)
        vig = 1.0 - 0.28 * (((vx / w - 0.45) ** 2) + ((vy / h - 0.4) ** 2))
        arr *= vig[..., None]
        arr += rng.normal(0, 3.0, size=arr.shape).astype(np.float32)
        out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB").filter(ImageFilter.GaussianBlur(0.35))
    else:
        out = page.rotate(style["angle"], resample=Image.BICUBIC, expand=False, fillcolor=(236, 230, 212))
    return out


def check_text_layer(pdf: bytes, inv) -> None:
    """The key values must be readable from the text layer exactly as the pipeline will compare them."""
    doc = pdfium.PdfDocument(pdf)
    text = doc[0].get_textpage().get_text_range()
    doc.close()
    v = inv["vendor"]
    must = [inv["inv_no"], v["gstin"], COMPANY["gstin"], inv["bank"]["account_number"], inv["bank"]["ifsc"],
            inr(inv["total"]), inr(inv["taxable"]), v["legal_name"] if v["layout"] != "B" else v["legal_name"].upper()]
    must += [ln["hsn"] for ln in inv["lines"]] + [inr(ln["amount"]) for ln in inv["lines"]]
    if inv["print_po"]:
        must.append(inv["po"])
    for m in must:
        assert m in text, (inv["file"], m)
    if not inv["print_po"]:
        assert re.search(r"P\.?O|purchase order|order no", text, re.I) is None, inv["file"]


def write_pdf(path: Path, inv) -> None:
    pdf = render_text_pdf(inv)
    check_text_layer(pdf, inv)
    if inv.get("scan"):
        style = SCAN_STYLES[inv["scan"]]
        img = scanify(pdf, style)
        buf = io.BytesIO()
        fixed = (inv["date"] + timedelta(days=1)).timetuple()  # fixed dates keep the file byte-identical across runs
        img.save(buf, "PDF", resolution=float(style["dpi"]), quality=82, title="Scan", creationDate=fixed, modDate=fixed)
        pdf = buf.getvalue()
    path.write_bytes(pdf)


# =====================================================================================
# Seed SQL
# =====================================================================================

def sql_str(s) -> str:
    if s is None:
        return "null"
    return "'" + str(s).replace("'", "''") + "'"


def sql_arr(xs) -> str:
    if not xs:
        return "'{}'::text[]"
    return "array[" + ", ".join(sql_str(x) for x in xs) + "]::text[]"


def sql_num(x) -> str:
    return f"{D(x):f}"


def build_seed_sql() -> str:
    I = "  "
    out = []
    out.append("-- AP Invoice Agent - seed data.")
    out.append("-- GENERATED by scripts/generate_samples.py (single source of truth with samples/*.pdf). Do not edit by hand.")
    out.append("-- Run after schema.sql. reset_demo() is also called by the app's Reset demo button.")
    out.append("-- It clears invoices + audit log and restores master data. extraction_cache and ai_text_cache are kept")
    out.append("-- on purpose so every demo run is identical.")
    out.append("")
    out.append("create or replace function reset_demo() returns void")
    out.append("language plpgsql as $$")
    out.append("begin")
    out.append(I + "-- 'where true' keeps pg_safeupdate happy when called through the API")
    for t in ["audit_log", "invoices", "grn_lines", "grns", "po_lines", "purchase_orders", "vendor_items",
              "vendor_bank_accounts", "vendors", "company"]:
        out.append(f"{I}delete from {t} where true;")
    out.append("")
    out.append(f"{I}insert into company (id, legal_name, gstin, state_code, address) values")
    out.append(f"{I}{I}(1, {sql_str(COMPANY['legal_name'])}, {sql_str(COMPANY['gstin'])}, {sql_str(COMPANY['state_code'])}, {sql_str(COMPANY['address'])});")
    out.append("")
    out.append(f"{I}insert into vendors (id, legal_name, aliases, gstin, state_code, status, address, contact_name, contact_email, contact_phone, payment_terms) values")
    rows = []
    for v in VENDORS:
        rows.append(f"{I}{I}({sql_str(v['id'])}, {sql_str(v['legal_name'])}, {sql_arr(v['aliases'])}, {sql_str(v['gstin'])}, "
                    f"{sql_str(v['state_code'])}, 'active', {sql_str(v['address'])}, {sql_str(v['contact_name'])}, "
                    f"{sql_str(v['contact_email'])}, {sql_str(v['contact_phone'])}, {sql_str(v['payment_terms'])})")
    out.append(",\n".join(rows) + ";")
    out.append("")
    out.append(f"{I}insert into vendor_bank_accounts (id, vendor_id, account_number, ifsc, bank_name, is_primary) values")
    rows = [f"{I}{I}({b['id']}, {sql_str(b['vendor_id'])}, {sql_str(b['account_number'])}, {sql_str(b['ifsc'])}, "
            f"{sql_str(b['bank_name'])}, {'true' if b['is_primary'] else 'false'})" for b in BANK_ACCOUNTS]
    out.append(",\n".join(rows) + ";")
    out.append(f"{I}perform setval(pg_get_serial_sequence('vendor_bank_accounts', 'id'), (select max(id) from vendor_bank_accounts));")
    out.append("")
    out.append(f"{I}insert into vendor_items (id, vendor_id, hsn, description, gst_rate) values")
    rows = [f"{I}{I}({it['id']}, {sql_str(it['vendor_id'])}, {sql_str(it['hsn'])}, {sql_str(it['description'])}, {sql_num(it['gst_rate'])})"
            for it in VENDOR_ITEMS]
    out.append(",\n".join(rows) + ";")
    out.append(f"{I}perform setval(pg_get_serial_sequence('vendor_items', 'id'), (select max(id) from vendor_items));")
    out.append("")
    out.append(f"{I}insert into purchase_orders (po_number, vendor_id, po_date, status, payment_mode, total) values")
    rows = [f"{I}{I}({sql_str(p['po_number'])}, {sql_str(p['vendor_id'])}, '{p['po_date'].isoformat()}', {sql_str(p['status'])}, "
            f"{sql_str(p['payment_mode'])}, {sql_num(p['total'])})" for p in PURCHASE_ORDERS]
    out.append(",\n".join(rows) + ";")
    out.append("")
    out.append(f"{I}insert into po_lines (po_number, line_no, hsn, description, qty_ordered, unit, rate, qty_billed) values")
    rows = []
    for p in PURCHASE_ORDERS:
        for l in p["lines"]:
            rows.append(f"{I}{I}({sql_str(p['po_number'])}, {l['line_no']}, {sql_str(l['hsn'])}, {sql_str(l['description'])}, "
                        f"{l['qty_ordered']}, {sql_str(l['unit'])}, {sql_num(l['rate'])}, {l['qty_billed']})")
    out.append(",\n".join(rows) + ";")
    out.append("")
    out.append(f"{I}insert into grns (grn_number, po_number, received_date) values")
    rows = [f"{I}{I}({sql_str(g['grn_number'])}, {sql_str(g['po_number'])}, '{g['received_date'].isoformat()}')" for g in GRNS]
    out.append(",\n".join(rows) + ";")
    out.append("")
    out.append(f"{I}insert into grn_lines (grn_number, po_line_no, qty_received, qty_accepted) values")
    rows = [f"{I}{I}({sql_str(g['grn_number'])}, {ln}, {rec}, {acc})" for g in GRNS for ln, rec, acc in g["lines"]]
    out.append(",\n".join(rows) + ";")
    out.append("")
    out.append(f"{I}-- restart the queue counter so queue positions are identical on every demo run")
    out.append(f"{I}perform setval(pg_get_serial_sequence('invoices', 'queue_position'), 1, false);")
    out.append(f"{I}insert into app_state (id, queue_state) values (1, 'running')")
    out.append(f"{I}{I}on conflict (id) do update set queue_state = 'running';")
    out.append("end $$;")
    out.append("")
    out.append("select reset_demo();")
    out.append("")
    return "\n".join(out)


# =====================================================================================
# Manifest + EXPECTED.md
# =====================================================================================

def build_manifest() -> list[dict]:
    return [{"file": s["file"], "title": s["title"], "description": s["description"],
             "expected_status": s["expected_status"], "expected_review_list": s["expected_review_list"],
             "run_after": s["run_after"]} for s in SAMPLES]


def build_expected_md(invoices, info) -> str:
    sim = info["sims"][LOOKALIKE_TARGET]
    L = []
    L.append("# Expected results for the 10 sample invoices")
    L.append("")
    L.append("_Generated by `scripts/generate_samples.py` from the same data as `supabase/seed.sql`. Do not edit by hand._")
    L.append("")
    L.append(f"Demo date: {TODAY.isoformat()}. Buyer: **{COMPANY['legal_name']}**, GSTIN `{COMPANY['gstin']}`, Maharashtra (27). "
             "Every invoice prints this buyer GSTIN, place of supply Maharashtra (27), payment terms and due date. "
             "All ledgers (`po_lines.qty_billed`) start at 0 after Reset demo. Run order: 01 to 10 "
             "(#3 and #4 must run after #2).")
    L.append("")
    L.append("## Vendors")
    L.append("")
    L.append("| ID | Legal name | State | GSTIN | Primary bank (A/c / IFSC) | Contact | Terms | Layout |")
    L.append("|---|---|---|---|---|---|---|---|")
    for v in VENDORS:
        b = primary_bank(v["id"])
        L.append(f"| {v['id']} | {v['legal_name']} | {STATE_NAMES[v['state_code']]} ({v['state_code']}) | `{v['gstin']}` | "
                 f"`{b['account_number']}` / `{b['ifsc']}` ({b['bank_name']}) | {v['contact_name']}, {v['contact_email']} | "
                 f"{v['payment_terms']} | {v['layout']} |")
    L.append("")
    L.append("## Purchase orders and GRNs")
    L.append("")
    L.append("| PO | Vendor | Mode | Lines (HSN: qty x rate) | GRNs (accepted) |")
    L.append("|---|---|---|---|---|")
    for p in PURCHASE_ORDERS:
        lines = "; ".join(f"{l['hsn']}: {l['qty_ordered']} {l['unit']} x {inr(l['rate'])}" for l in p["lines"])
        grns = "; ".join(f"{g['grn_number']} {g['received_date'].isoformat()} (" +
                         ", ".join(f"L{ln}: {acc}" for ln, _, acc in g["lines"]) + ")"
                         for g in GRNS if g["po_number"] == p["po_number"])
        L.append(f"| {p['po_number']} | {p['vendor_id']} | {p['payment_mode']} | {lines} | {grns} |")
    L.append("")
    L.append("## Samples")
    for inv in invoices:
        s = next(x for x in SAMPLES if x["key"] == inv["key"])
        v = inv["vendor"]
        b = inv["bank"]
        L.append("")
        L.append(f"### {inv['file']} - {s['title']}")
        L.append("")
        status = s["expected_status"] + (f": {s['expected_review_list']}" if s["expected_review_list"] else "")
        L.append(f"- **Expected:** {status}" + (f" (run after `{s['run_after']}`)" if s["run_after"] else ""))
        L.append(f"- Vendor: {v['legal_name']} ({v['id'] or 'NOT on record'}), GSTIN `{v['gstin']}`")
        L.append(f"- Invoice no. `{inv['inv_no']}` (normalised `{normalize_invoice_number(inv['inv_no'])}`), "
                 f"date {inv['date'].isoformat()}, due {inv['due'].isoformat()}")
        L.append(f"- PO printed: {inv['po'] if inv['print_po'] else '**none**'}" +
                 ("" if inv["print_po"] else f" (seed has {inv['po']} for these items)"))
        L.append(f"- Format: {'scanned image PDF, no text layer' if inv.get('scan') else 'text PDF'}, layout {v['layout']}")
        lines = "; ".join(f"{ln['hsn']} {ln['description']}: {fmt_qty(ln['qty'])} {ln['unit']} x {inr(ln['rate'])} = {inr(ln['amount'])}"
                          for ln in inv["lines"])
        L.append(f"- Lines: {lines}")
        taxes = ", ".join(f"{a} = {inr(x)}" for a, x in tax_rows(inv))
        L.append(f"- Taxable {inr(inv['taxable'])}; {taxes}; **total {inr(inv['total'])}**")
        L.append(f"- Bank printed: `{b['account_number']}` / `{b['ifsc']}` ({b['bank_name']})")
        fires = s["fires"].replace("{sim}", f"{sim:.4f}")
        if inv["key"] == "08":
            held = inv["total"] - info["approved8"]
            fires += f" Approved amount {inr(info['approved8'])}, held {inr(held)} (incl. GST)."
        L.append(f"- **Checks that fire:** {fires}")
    L.append("")
    L.append("## Look-alike similarity (#6)")
    L.append("")
    L.append(f"`normalizeVendorName` of the invoice name = `{info['fake_norm']}`. Similarity (1 - Levenshtein / longer length):")
    L.append("")
    for vid, sv in info["sims"].items():
        L.append(f"- {vid} {VENDOR_BY_ID[vid]['legal_name']}: {sv:.4f}")
    L.append("")
    return "\n".join(L)


# =====================================================================================

def main() -> None:
    SAMPLES_DIR.mkdir(exist_ok=True)
    by_key = {s["key"]: s for s in SAMPLES}
    invoices = [build_invoice(s, by_key) for s in SAMPLES]
    info = check_all(invoices)

    for inv in invoices:
        write_pdf(SAMPLES_DIR / inv["file"], inv)
    SEED_SQL.write_text(build_seed_sql(), encoding="utf-8", newline="\n")
    (SAMPLES_DIR / "manifest.json").write_text(json.dumps(build_manifest(), indent=2) + "\n", encoding="utf-8", newline="\n")
    (SAMPLES_DIR / "EXPECTED.md").write_text(build_expected_md(invoices, info), encoding="utf-8", newline="\n")

    print("Look-alike similarity vs", info["fake_norm"])
    for vid, sv in info["sims"].items():
        print(f"  {vid} {normalize_vendor_name(VENDOR_BY_ID[vid]['legal_name']):40s} {sv:.4f}")
    print()
    print(f"{'file':26s} {'vendor':5s} {'PO':8s} {'inv no':15s} {'date':10s} {'taxable':>12s} {'tax':>11s} {'total':>12s}  bank")
    for inv in invoices:
        print(f"{inv['file']:26s} {inv['vendor']['id'] or 'FAKE':5s} {(inv['po'] if inv['print_po'] else '-'):8s} "
              f"{inv['inv_no']:15s} {inv['date'].isoformat():10s} {inr(inv['taxable']):>12s} {inr(inv['tax']):>11s} "
              f"{inr(inv['total']):>12s}  {inv['bank']['account_number']}/{inv['bank']['ifsc']}")
    print(f"\nWrote {len(invoices)} PDFs, manifest.json, EXPECTED.md to {SAMPLES_DIR} and {SEED_SQL}")


if __name__ == "__main__":
    main()
