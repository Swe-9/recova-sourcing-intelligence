"""Create the bid documents of the standard workspace: six sourcing events across three sites, each with a BOQ,
a technical specification and vendor quotations in PDF, XLSX and DOCX. Not deployed.

Requires: reportlab, openpyxl, python-docx.   Run:  python3 tools/make_documents.py
"""
from __future__ import annotations

import datetime as dt
import hashlib
import random
import re
import shutil
from pathlib import Path

import docx
import openpyxl
from docx.shared import Pt
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib import colors
from reportlab.lib.fonts import addMapping
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parents[1] / "workspace"
BUYER = "Recova Materials Pvt Ltd"
SITES = {
    "hosur": ("Hydrometallurgy Plant 2, Hosur", "Plot 14-B, SIPCOT Industrial Park, Phase II, Hosur 635126, Tamil Nadu"),
    "chakan": ("Pre-treatment Plant 1, Chakan", "Gat No. 312, MIDC Chakan Phase IV, Pune 410501, Maharashtra"),
    "lab": ("Central Quality Laboratory, Hosur", "Plot 14-B, SIPCOT Industrial Park, Phase II, Hosur 635126, Tamil Nadu"),
}

FONT, FONT_B = "Helvetica", "Helvetica-Bold"
for reg, bold in [("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
                  ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")]:
    if Path(reg).exists() and Path(bold).exists():
        pdfmetrics.registerFont(TTFont("U", reg)); pdfmetrics.registerFont(TTFont("U-B", bold))
        addMapping("U", 0, 0, "U"); addMapping("U", 1, 0, "U-B"); addMapping("U", 0, 1, "U"); addMapping("U", 1, 1, "U-B")
        FONT, FONT_B = "U", "U-B"
        break

# ------------------------------------------------------------------------------------------------
# Events
# ------------------------------------------------------------------------------------------------
EVENTS = [
    {
        "code": "RFQ-2026-014", "rfq": "RMPL/PROC/RFQ/2026/014", "date": "12-11-2026", "site": "hosur",
        "title": "HMP-2 Leaching & Purification Package", "spec_no": "HMP2-TS-LP-001 Rev.B", "delivery_note": "Required delivery: within 16 weeks from purchase order.",
        "intro": ["Process duty: sulphuric-acid leaching of lithium-ion battery black mass (NMC and LFP) with hydrogen-peroxide reductant at 80-95 °C and pH 1.0-1.5, followed by solid-liquid separation and impurity removal ahead of solvent extraction.",
                  "Equipment shall be designed to ASME Sec. VIII Div. 1 / IS 2825. Motors shall comply with IS 12615 / IEC 60034-30-1. Electrical equipment in the solvent-extraction area shall be certified for Zone 1, gas group IIB."],
        "boq": [
            ("A. REACTION & SEPARATION", "Agitated leach reactor, 25 m3 working volume, SS904L wetted parts, limpet-coil jacket", "Nos", 2, 4850000),
            (None, "Top-entry agitator with 37 kW IE3 motor, gearbox and double mechanical seal", "Nos", 2, 1150000),
            (None, "Membrane filter press, 120 m2 filtration area, PP plates, automatic plate shifter", "Nos", 1, 2600000),
            (None, "Slurry transfer pump, 40 m3/h, natural-rubber lined", "Nos", 4, 285000),
            (None, "Plate heat exchanger for leach liquor, titanium plates", "Nos", 2, 640000),
            ("B. PIPING & AIR POLLUTION CONTROL", "PVDF-lined MS piping DN80 with fittings", "m", 260, 6800),
            (None, "Two-stage wet scrubber for acid fumes, 10,000 m3/h, FRP construction", "Nos", 1, 1450000),
            ("C. ELECTRICAL & AUTOMATION", "PLC / SCADA control system with field instrumentation", "Set", 1, 2200000),
            ("D. STRUCTURAL & SERVICES", "Operating platforms and structural steel, fabricated and painted", "MT", 18, 145000),
            (None, "Installation, testing and commissioning", "Lot", 1, 1800000),
        ],
        "spec": [
            ("A. Leach reactor", None, None, None),
            ("Working volume", "≥ 25", "m3", "Yes"), ("Material of construction (wetted)", "SS904L", "", "Yes"), ("Design pressure", "≥ 3.5", "bar(g)", "No"),
            ("Design temperature", "≥ 110", "°C", "No"), ("Corrosion allowance", "≥ 3", "mm", "No"),
            ("B. Agitator", None, None, None),
            ("Motor rating", "≥ 37", "kW", "Yes"), ("Motor efficiency class", "IE3 or better", "", "Yes"), ("Motor enclosure protection", "IP55 min", "", "Yes"),
            ("Agitator speed", "≤ 90", "rpm", "No"), ("Shaft sealing", "Double mechanical seal", "", "Yes"),
            ("C. Filtration and transfer", None, None, None),
            ("Filtration area", "≥ 120", "m2", "No"), ("Filter plate material", "Polypropylene (PP)", "", "No"), ("Slurry pump capacity", "≥ 40", "m3/h", "No"), ("Pump lining", "Natural rubber", "", "No"),
            ("D. Fume scrubbing", None, None, None),
            ("Scrubber air flow", "≥ 10,000", "m3/h", "No"), ("Acid mist removal efficiency", "≥ 99", "%", "No"),
            ("E. Electrical and controls", None, None, None),
            ("Hazardous area protection (SX area)", "Ex d IIB T4", "", "Yes"), ("PLC platform", "Siemens S7-1500 or equivalent", "", "No"),
            ("F. General", None, None, None),
            ("Warranty", "≥ 24", "months", "No"), ("Delivery period", "≤ 112", "days", "No"),
        ],
        "vendors": [
            {"name": "Shreeji Process Engineering Pvt Ltd", "fmt": "pdf", "file": "Quotation_Shreeji_Process_Engineering.pdf", "ref": "SPE/Q/26/0918", "date": "28-11-2026",
             "address": "Plot 17, GIDC Phase II, Vatva, Ahmedabad 382445 | GSTIN 24AAHCS7713K1Z2 | projects@shreejiprocess.in",
             "rates": [4620000, 1090000, 2480000, 268000, 615000, 6450, 1395000, 2140000, 138000, 1650000], "arith": {5: 20000},
             "tech": {"Working volume": "28 m3", "Design pressure": "4 bar(g)", "Design temperature": "120 °C", "Corrosion allowance": "3 mm", "Motor rating": "37 kW",
                      "Agitator speed": "84 rpm", "Filtration area": "125 m2", "Slurry pump capacity": "45 m3/h", "Scrubber air flow": "11,000 m3/h", "Acid mist removal efficiency": "99.5 %", "PLC platform": "Siemens S7-1500"},
             "terms": ["Price Basis: FOR site, Hosur", "Payment Terms: 20% advance with PO, 70% against dispatch documents, 10% after commissioning",
                       "Delivery: 14-16 weeks from date of PO and drawing approval", "Freight: Included up to site (FOR destination)", "Taxes: GST @ 18% extra as applicable",
                       "Warranty: 18 months from date of commissioning", "Validity: 60 days from date of quotation", "Makes: Motors - Siemens / ABB; PLC - Siemens S7-1500; Filter cloth - Sefar."]},
            {"name": "Kalinga Chemequip Ltd", "fmt": "xlsx", "file": "Quotation_Kalinga_Chemequip.xlsx", "ref": "KCL/HYD/26/2271", "date": "20-11-2026",
             "address": "Plot 44, Chandaka Industrial Estate, Bhubaneswar 751024 | GSTIN 21AACCK5508F1ZT",
             "rates": [4980000, 1320000, 2390000, 296000, 598000, 6900, 1520000, 2090000, 149000, 1720000], "qty": {5: 240},
             "extra": [("Commissioning and 2-year operational spares", "Lot", 1, 385000)], "makes": {0: "KCL", 1: "KCL / Bonfiglioli (55 kW)", 2: "KCL", 7: "Siemens"},
             "tech": {"Working volume": "30 m3", "Design pressure": "4 bar(g)", "Design temperature": "120 °C", "Corrosion allowance": "4 mm", "Motor rating": "55 kW",
                      "Agitator speed": "75 rpm", "Shaft sealing": "Double mechanical seal (cartridge)", "Filtration area": "130 m2", "Slurry pump capacity": "48 m3/h",
                      "Scrubber air flow": "12,000 m3/h", "Acid mist removal efficiency": "99.5 %", "PLC platform": "Siemens S7-1500"},
             "terms": ["Price Basis: Ex-works Bhubaneswar", "Payment Terms: 10% advance with PO, balance 90% within 45 days from date of delivery",
                       "Delivery Period: 20 weeks from date of PO", "Freight: Extra at actuals, to be borne by purchaser", "Taxes: GST @ 18% extra",
                       "Warranty: 24 months from date of commissioning", "Validity: Offer valid for 30 days from date of quotation"]},
            {"name": "Novaflow Systems LLP", "fmt": "docx", "file": "Quotation_Novaflow_Systems.docx", "ref": "NFS/2026/OFF/447", "date": "05-12-2026",
             "address": "Survey No. 212, Chakan Industrial Area Phase III, Pune 410501 | GSTIN 27AAVFN4471C1Z9",
             "rates": [4150000, 905000, 2310000, 251000, 572000, 6100, 820000, 1980000, 132000, None], "gt_error": 50000,
             "desc": {0: "Agitated leach reactor, 25 m3 working volume, SS316L wetted parts, limpet-coil jacket", 6: "Single-stage wet scrubber for acid fumes, 10,000 m3/h, FRP construction"},
             "tech": {"Working volume": "25 m3", "Material of construction (wetted)": "SS316L", "Design pressure": "3.5 bar(g)", "Design temperature": "100 °C", "Corrosion allowance": "3 mm",
                      "Motor rating": "37 kW", "Motor efficiency class": "IE2", "Motor enclosure protection": "IP54", "Agitator speed": "88 rpm", "Shaft sealing": "Single mechanical seal",
                      "Filtration area": "120 m2", "Filter plate material": "PP", "Slurry pump capacity": "40 m3/h", "Scrubber air flow": "10,000 m3/h",
                      "Acid mist removal efficiency": "As per manufacturer standard", "PLC platform": "Allen-Bradley ControlLogix"},
             "terms": ["Payment: 40% advance with PO, balance 60% before dispatch", "Delivery: 12 weeks from date of PO", "Freight: Inclusive, door delivery at site", "GST: 18% extra",
                       "Warranty: 12 months from commissioning or 18 months from supply, whichever is earlier", "Validity: 45 days",
                       "Deviation: Reactor wetted parts offered in SS316L in lieu of SS904L and agitator motor in IE2 to meet the delivery schedule.",
                       "Exclusions: Civil foundations, grouting and insulation in purchaser's scope. Installation and commissioning not in our scope."]},
        ],
    },
    {
        "code": "RFQ-2026-011", "rfq": "RMPL/PROC/RFQ/2026/011", "date": "02-10-2026", "site": "chakan",
        "title": "Pre-treatment Line 2 - Shredding & Black-Mass Separation", "spec_no": "PTP1-TS-SH-004 Rev.A", "delivery_note": "Required delivery: within 24 weeks from purchase order.",
        "intro": ["Duty: mechanical pre-treatment of discharged EV battery modules and production scrap (NMC, LFP) at 2 t/h, producing black mass, copper and aluminium foil fractions and steel.",
                  "Shredding shall take place under nitrogen with continuous oxygen monitoring. Equipment shall comply with ATEX Zone 22 requirements and IS/IEC 60034 motor standards."],
        "boq": [
            ("A. SHREDDING", "Two-stage shredder for EV battery modules under nitrogen atmosphere, 2 t/h", "Nos", 1, 38500000),
            (None, "Nitrogen generation and inerting system, 150 Nm3/h, with oxygen analysers", "Set", 1, 4200000),
            (None, "Granulator with 10 mm screen", "Nos", 1, 6800000),
            ("B. SEPARATION", "Zig-zag air classifier for foil and black-mass separation", "Nos", 1, 3900000),
            (None, "Three-deck vibratory sieving machine", "Nos", 2, 1450000),
            (None, "Overband magnetic separator", "Nos", 1, 1100000),
            (None, "Eddy-current separator for aluminium and copper", "Nos", 1, 4600000),
            ("C. DUST & MATERIAL HANDLING", "Pulse-jet dust collector with HEPA polishing stage, 18,000 m3/h", "Nos", 1, 5200000),
            (None, "Belt, screw and pneumatic conveyors", "Lot", 1, 3600000),
            ("D. ELECTRICAL, AUTOMATION & SERVICES", "MCC, PLC and SCADA with safety interlocks", "Lot", 1, 4800000),
            (None, "Erection, testing and commissioning", "Lot", 1, 3200000),
        ],
        "spec": [
            ("A. Shredder", None, None, None),
            ("Throughput", "≥ 2", "t/h", "Yes"), ("Oxygen in shredding chamber", "≤ 2", "%", "Yes"), ("Main drive power", "≥ 110", "kW", "No"), ("Explosion protection", "ATEX Zone 22", "", "Yes"),
            ("B. Granulator", None, None, None),
            ("Output particle size", "≤ 10", "mm", "No"), ("Motor efficiency class", "IE3 or better", "", "Yes"),
            ("C. Separation", None, None, None),
            ("Black-mass recovery", "≥ 95", "%", "Yes"), ("Copper / aluminium fraction purity", "≥ 98", "%", "No"),
            ("D. Dust collection", None, None, None),
            ("Dust collector air flow", "≥ 18,000", "m3/h", "No"), ("Outlet dust concentration", "≤ 5", "mg/Nm3", "No"),
            ("E. General", None, None, None),
            ("Noise level at 1 m", "≤ 85", "dB(A)", "No"), ("Motor enclosure protection", "IP55 min", "", "No"), ("Warranty", "≥ 24", "months", "No"), ("Delivery period", "≤ 168", "days", "No"),
        ],
        "vendors": [
            {"name": "Vecor Recycling Systems GmbH", "fmt": "pdf", "file": "Quotation_Vecor_Recycling_Systems.pdf", "ref": "VRS-IN-2026-0387", "date": "21-10-2026", "currency": "EUR", "factor": 1.11,
             "address": "Industriestrasse 42, 86167 Augsburg, Germany | VAT DE318552904 | sales@vecor-recycling.de",
             "tech": {"Throughput": "2.4 t/h", "Oxygen in shredding chamber": "1.5 %", "Main drive power": "132 kW", "Explosion protection": "ATEX Zone 22, certified", "Black-mass recovery": "96.5 %"},
             "terms": ["Price Basis: FCA Augsburg, Germany (Incoterms 2020)", "Payment Terms: 30% advance with PO, 60% against shipping documents, 10% after commissioning",
                       "Delivery: 24 weeks ex-works from receipt of advance", "Freight: Sea freight and transit insurance extra, to be borne by purchaser",
                       "Taxes: Customs duty and IGST in purchaser's account", "Warranty: 24 months from commissioning", "Validity: 90 days from date of offer",
                       "Supervision of erection and commissioning by Vecor engineers included."]},
            {"name": "Precimeca Engineering Pvt Ltd", "fmt": "xlsx", "file": "Quotation_Precimeca_Engineering.xlsx", "ref": "PEPL/Q/2026/1164", "date": "26-10-2026", "factor": 0.965,
             "address": "Survey No. 88, Bhosari MIDC, Pune 411026 | GSTIN 27AAECP4418N1ZK", "arith": {4: 45000},
             "extra": [("Spare shredder knife set (first fill)", "Set", 1, 640000)], "makes": {0: "Precimeca", 2: "Precimeca", 6: "Precimeca / IMRO licence", 9: "Siemens"},
             "tech": {"Noise level at 1 m": "87 dB(A)", "Black-mass recovery": "95.5 %"},
             "terms": ["Price Basis: FOR site, Chakan", "Payment Terms: 15% advance with PO, 75% before dispatch, 10% after performance guarantee test",
                       "Delivery Period: 20 weeks from date of PO", "Freight: Included up to site", "Taxes: GST @ 18% extra",
                       "Warranty: 18 months from date of commissioning", "Validity: 90 days from date of quotation"]},
            {"name": "Tecnoshred Machines Pvt Ltd", "fmt": "docx", "file": "Quotation_Tecnoshred_Machines.docx", "ref": "TSM/OFF/26-27/093", "date": "24-10-2026", "factor": 0.86,
             "address": "Plot C-19, Kondhwa Industrial Estate, Pune 411048 | GSTIN 27AAGCT6620B1ZD", "missing": [8],
             "tech": {"Oxygen in shredding chamber": "3 %", "Explosion protection": "Zone 22 (non-certified)", "Outlet dust concentration": "10 mg/Nm3", "Black-mass recovery": "95 %"},
             "terms": ["Payment: 40% advance with PO, balance 60% against proforma before dispatch", "Delivery: 18 weeks from PO", "Freight: Included", "GST: 18% extra",
                       "Warranty: 12 months from supply", "Validity: 30 days from date of offer",
                       "Exclusions: Conveyors and chutes in purchaser's scope. Civil works excluded."]},
        ],
    },
    {
        "code": "RFQ-2026-009", "rfq": "RMPL/PROC/RFQ/2026/009", "date": "18-09-2026", "site": "hosur",
        "title": "MVR Crystalliser - Nickel & Cobalt Sulphate", "spec_no": "HMP2-TS-CR-002 Rev.C", "delivery_note": "Required delivery: within 26 weeks from purchase order.",
        "intro": ["Duty: evaporation and crystallisation of purified nickel and cobalt sulphate solutions to battery-grade NiSO4·6H2O and CoSO4·7H2O using mechanical vapour recompression.",
                  "All wetted parts in contact with process liquor shall be Duplex SS 2205 or better. Pressure equipment to ASME Sec. VIII Div. 1."],
        "boq": [
            ("A. EVAPORATION & CRYSTALLISATION", "MVR evaporator-crystalliser, 6 m3/h feed, Duplex 2205 wetted parts", "Set", 1, 62000000),
            (None, "Mechanical vapour recompression fan with VFD", "Nos", 1, 18500000),
            (None, "Pusher centrifuge, 3 t/h crystal", "Nos", 2, 4800000),
            (None, "Vibrating fluid-bed dryer and cooler", "Nos", 1, 7200000),
            ("B. TANKAGE & TRANSFER", "FRP mother-liquor tank, 30 m3", "Nos", 3, 950000),
            (None, "Process pumps, Duplex 2205", "Nos", 8, 380000),
            ("C. CONTROLS & SERVICES", "Instrumentation and DCS integration", "Lot", 1, 5600000),
            (None, "Erection, testing and commissioning", "Lot", 1, 4500000),
        ],
        "spec": [
            ("A. Crystalliser", None, None, None),
            ("Feed capacity", "≥ 6", "m3/h", "Yes"), ("Specific energy consumption", "≤ 35", "kWh/t", "No"), ("Wetted material", "Duplex SS 2205", "", "Yes"),
            ("Product purity", "≥ 99.5", "%", "Yes"), ("Mean crystal size", "≥ 0.4", "mm", "No"),
            ("B. Centrifuge and dryer", None, None, None),
            ("Centrifuge cake moisture", "≤ 3", "%", "No"), ("Dryer product moisture", "≤ 0.5", "%", "No"), ("Centrifuge motor efficiency class", "IE3 or better", "", "Yes"),
            ("C. General", None, None, None),
            ("Noise level at 1 m", "≤ 85", "dB(A)", "No"), ("Design code", "ASME Sec VIII Div 1", "", "No"), ("Warranty", "≥ 18", "months", "No"), ("Delivery period", "≤ 182", "days", "No"),
        ],
        "vendors": [
            {"name": "Aqualis Thermal Engineering Ltd", "fmt": "pdf", "file": "Quotation_Aqualis_Thermal_Engineering.pdf", "ref": "ATE/CRY/2026/0211", "date": "09-10-2026", "factor": 1.02,
             "address": "Unit 4, Phase I, Peenya Industrial Area, Bengaluru 560058 | GSTIN 29AACCA2287H1ZV",
             "tech": {"Specific energy consumption": "32 kWh/t", "Product purity": "As per process guarantee"},
             "terms": ["Price Basis: FOR site, Hosur", "Payment Terms: 10% advance with PO against ABG, 80% against dispatch, 10% after PG test",
                       "Delivery: 24-26 weeks from date of PO", "Freight: Included", "Taxes: GST @ 18% extra", "Warranty: 18 months from commissioning", "Validity: 120 days from date of offer"]},
            {"name": "Evapro Process Technologies Pvt Ltd", "fmt": "xlsx", "file": "Quotation_Evapro_Process_Technologies.xlsx", "ref": "EPT/2026/Q/0588", "date": "12-10-2026", "factor": 0.94,
             "address": "Plot 61, Sector 7, IMT Manesar, Gurugram 122050 | GSTIN 06AACCE3391R1ZS",
             "tech": {"Specific energy consumption": "38 kWh/t"},
             "terms": ["Price Basis: Ex-works Manesar", "Payment Terms: 25% advance with PO, 65% before dispatch, 10% after commissioning",
                       "Delivery Period: 26 weeks from date of PO", "Freight: Rs. 4,50,000 extra", "Taxes: GST @ 18% extra", "Warranty: 12 months from commissioning",
                       "Validity: 120 days from date of quotation"]},
            {"name": "Crystallo Systems India Pvt Ltd", "fmt": "docx", "file": "Quotation_Crystallo_Systems.docx", "ref": "CSI/OFF/2026/142", "date": "15-10-2026", "factor": 0.97,
             "address": "B-207, TTC Industrial Area, Mahape, Navi Mumbai 400710 | GSTIN 27AAFCC8820G1ZB",
             "desc": {0: "MVR evaporator-crystalliser, 6 m3/h feed, SS 316L wetted parts", 5: "Process pumps, SS 316L"},
             "tech": {"Wetted material": "SS 316L", "Product purity": "99.6 %"},
             "terms": ["Payment: 20% advance with PO, 70% before dispatch, 10% after commissioning", "Delivery: 22 weeks from PO", "Freight: Inclusive", "GST: 18% extra",
                       "Warranty: 18 months from supply", "Validity: 120 days",
                       "Deviation: Wetted parts offered in SS 316L in lieu of Duplex 2205; Duplex option available at 9% extra."]},
        ],
    },
    {
        "code": "RFQ-2026-006", "rfq": "RMPL/PROC/RFQ/2026/006", "date": "21-07-2026", "site": "hosur",
        "title": "Effluent Treatment & ZLD Plant, 150 KLD", "spec_no": "HMP2-TS-ET-001 Rev.B", "delivery_note": "Required delivery: within 20 weeks from purchase order.",
        "intro": ["Duty: treatment of acidic, metal-bearing effluent from leaching, solvent extraction and crystallisation to zero liquid discharge.",
                  "Treated water shall be reused as process make-up. Nickel and cobalt in treated water shall meet the limits below at all flows."],
        "boq": [
            ("A. PRE-TREATMENT", "Equalisation and neutralisation system with chemical dosing", "Set", 1, 3400000),
            (None, "Chemical precipitation and lamella clarifier, 10 m3/h", "Nos", 1, 2900000),
            (None, "Multimedia and activated-carbon filters", "Set", 1, 1650000),
            ("B. MEMBRANE & ZLD", "Ultrafiltration skid", "Set", 1, 3800000),
            (None, "Two-stage RO skid, 150 m3/day", "Set", 1, 6900000),
            (None, "Agitated thin-film dryer for RO reject", "Nos", 1, 8600000),
            (None, "Sludge filter press, 25 m2", "Nos", 1, 1250000),
            ("C. ELECTRICAL & SERVICES", "MCC, PLC and online analysers", "Lot", 1, 3100000),
            (None, "Erection, testing and commissioning", "Lot", 1, 2400000),
        ],
        "spec": [
            ("A. Capacity", None, None, None),
            ("Treatment capacity", "≥ 150", "m3/day", "Yes"), ("RO recovery", "≥ 75", "%", "No"), ("Overall water recovery", "≥ 95", "%", "Yes"),
            ("B. Treated water quality", None, None, None),
            ("Permeate TDS", "≤ 100", "mg/l", "No"), ("Nickel in treated water", "≤ 0.1", "mg/l", "Yes"),
            ("C. Equipment", None, None, None),
            ("ATFD wetted material", "SS316L", "", "No"), ("Connected power", "≤ 220", "kW", "No"), ("Pump motor efficiency class", "IE3 or better", "", "No"),
            ("D. General", None, None, None),
            ("Warranty", "≥ 24", "months", "No"), ("Delivery period", "≤ 140", "days", "No"),
        ],
        "vendors": [
            {"name": "Ionix Water Solutions Pvt Ltd", "fmt": "xlsx", "file": "Quotation_Ionix_Water_Solutions.xlsx", "ref": "IWS/ZLD/26/0419", "date": "12-08-2026", "factor": 0.95,
             "address": "No. 18, Ambattur Industrial Estate, Chennai 600058 | GSTIN 33AACCI5521M1ZP", "makes": {4: "Ionix / DuPont membranes", 5: "Ionix"},
             "terms": ["Price Basis: FOR site, Hosur", "Payment Terms: 10% advance with PO, 80% against delivery, 10% after commissioning",
                       "Delivery Period: 18 weeks from date of PO", "Freight: Included", "Taxes: GST @ 18% extra", "Warranty: 24 months from commissioning",
                       "Validity: 180 days from date of quotation"]},
            {"name": "Hydroclear Environmental Engineers", "fmt": "pdf", "file": "Quotation_Hydroclear_Environmental.pdf", "ref": "HEE/2026/OFF/781", "date": "14-08-2026", "factor": 1.06,
             "address": "Plot 9, Phase III, IDA Cherlapally, Hyderabad 500051 | GSTIN 36AAFFH7710C1ZQ",
             "tech": {"Connected power": "260 kW"},
             "terms": ["Price Basis: FOR site, Hosur", "Payment Terms: 20% advance with PO, 70% before dispatch, 10% after commissioning",
                       "Delivery: 20 weeks from PO", "Freight: Included up to site", "Taxes: GST @ 18% extra", "Warranty: 24 months from commissioning", "Validity: 180 days from date of quotation"]},
            {"name": "Purewave Technologies Pvt Ltd", "fmt": "docx", "file": "Quotation_Purewave_Technologies.docx", "ref": "PWT/Q/2026/356", "date": "18-08-2026", "factor": 0.88,
             "address": "C-44, Naroda GIDC, Ahmedabad 382330 | GSTIN 24AAHCP9932E1ZW",
             "tech": {"Overall water recovery": "90 %", "RO recovery": "72 %"},
             "terms": ["Payment: 30% advance with PO, balance before dispatch", "Delivery: 16 weeks", "Freight: Inclusive", "GST: 18% extra", "Warranty: 12 months from commissioning",
                       "Validity: 180 days", "Exclusions: Civil works and RO reject storage tank in purchaser's scope."]},
        ],
    },
    {
        "code": "RFQ-2026-017", "rfq": "RMPL/PROC/RFQ/2026/017", "date": "20-11-2026", "site": "chakan",
        "title": "Battery Discharge & Dismantling Stations", "spec_no": "PTP1-TS-DS-006 Rev.0", "delivery_note": "Required delivery: within 12 weeks from purchase order.",
        "intro": ["Duty: safe discharge of end-of-life EV battery packs (up to 950 V) with energy recovery to the plant grid, followed by manual dismantling to module level.",
                  "All stations shall include insulation monitoring, emergency stop and integration with the plant fire-detection system."],
        "boq": [
            ("A. DISCHARGE", "Regenerative discharge station, 50 kW, packs up to 950 V", "Nos", 4, 2350000),
            (None, "Thermal-runaway quarantine container with water deluge", "Nos", 2, 1850000),
            ("B. DISMANTLING", "Pack dismantling workstation with downdraft fume extraction", "Nos", 6, 640000),
            (None, "Pneumatic lifting manipulator, 500 kg", "Nos", 3, 1150000),
            (None, "Insulated tool kit, 1000 V rated", "Set", 12, 48000),
            ("C. SAFETY & HANDLING", "Aerosol fire-suppression system for dismantling bay", "Set", 1, 2200000),
            (None, "Cell sorting conveyor with vision inspection", "Set", 1, 3900000),
            (None, "Installation, testing and operator training", "Lot", 1, 1250000),
        ],
        "spec": [
            ("A. Discharge station", None, None, None),
            ("Discharge power", "≥ 50", "kW", "Yes"), ("Maximum pack voltage", "≥ 950", "V", "Yes"), ("Energy recovery efficiency", "≥ 92", "%", "No"), ("Enclosure protection", "IP54 min", "", "No"),
            ("B. Dismantling", None, None, None),
            ("Manipulator capacity", "≥ 500", "kg", "Yes"), ("Fume extraction per workstation", "≥ 1,500", "m3/h", "No"), ("Tool insulation rating", "≥ 1000", "V", "Yes"),
            ("C. Safety", None, None, None),
            ("Quarantine container fire rating", "EI 120", "", "No"), ("Gas detection", "H2, CO and VOC", "", "No"),
            ("D. General", None, None, None),
            ("Warranty", "≥ 12", "months", "No"), ("Delivery period", "≤ 84", "days", "No"),
        ],
        "vendors": [
            {"name": "Voltrek Energy Systems Pvt Ltd", "fmt": "pdf", "file": "Quotation_Voltrek_Energy_Systems.pdf", "ref": "VES/Q/2026/0733", "date": "05-12-2026", "factor": 1.0,
             "address": "Plot 23, Electronic City Phase II, Bengaluru 560100 | GSTIN 29AAGCV6614P1ZE",
             "tech": {"Energy recovery efficiency": "94 %", "Maximum pack voltage": "1000 V"},
             "terms": ["Price Basis: FOR site, Chakan", "Payment Terms: 20% advance with PO, 80% against delivery", "Delivery: 10-12 weeks from date of PO",
                       "Freight: Included", "Taxes: GST @ 18% extra", "Warranty: 24 months from commissioning", "Validity: 60 days from date of quotation"]},
            {"name": "Saferack Industrial Pvt Ltd", "fmt": "xlsx", "file": "Quotation_Saferack_Industrial.xlsx", "ref": "SIPL/2026/1290", "date": "08-12-2026", "factor": 0.91,
             "address": "Gat No. 67, Talawade Industrial Area, Pune 411062 | GSTIN 27AAKCS4471J1ZM", "missing": [0, 6],
             "tech": {"Discharge power": "Not offered", "Maximum pack voltage": "Not offered", "Energy recovery efficiency": "Not offered"},
             "terms": ["Price Basis: FOR site, Chakan", "Payment Terms: 30% advance with PO, balance against delivery", "Delivery Period: 8 weeks from date of PO",
                       "Freight: Included", "Taxes: GST @ 18% extra", "Warranty: 12 months from supply", "Validity: 45 days from date of quotation",
                       "Note: Discharge stations and sorting conveyor not in our scope of supply."]},
            {"name": "Electrion Automation LLP", "fmt": "docx", "file": "Quotation_Electrion_Automation.docx", "ref": "EAL/OFF/2026/208", "date": "11-12-2026", "factor": 0.97,
             "address": "Plot 5, Sector 10, PCNTDA Bhosari, Pune 411026 | GSTIN 27AAJFE2290K1ZT",
             "tech": {"Maximum pack voltage": "800 V", "Energy recovery efficiency": "93 %"},
             "terms": ["Payment: 25% advance with PO, 75% before dispatch", "Delivery: 16 weeks from PO", "Freight: Inclusive", "GST: 18% extra",
                       "Warranty: 12 months from commissioning", "Validity: 60 days",
                       "Deviation: Discharge station rated for packs up to 800 V; 950 V version under development."]},
        ],
    },
    {
        "code": "RFQ-2026-019", "rfq": "RMPL/PROC/RFQ/2026/019", "date": "10-12-2026", "site": "lab",
        "title": "ICP-OES Analyser for Metals Assay", "spec_no": "CQL-TS-AN-011 Rev.0", "delivery_note": "Required delivery: within 10 weeks from purchase order.",
        "intro": ["Duty: assay of lithium, nickel, cobalt, manganese, copper, aluminium and iron in black mass, leach liquor and finished salts for process control and product release.",
                  "Supply shall include method development for the listed matrices and IQ/OQ documentation."],
        "boq": [
            ("A. INSTRUMENTS", "ICP-OES spectrometer, dual view", "Nos", 1, 6800000),
            (None, "Autosampler, 240 positions", "Nos", 1, 650000),
            (None, "Microwave digestion system", "Nos", 1, 1900000),
            ("B. UTILITIES & SERVICES", "Argon gas manifold and regulators", "Set", 1, 280000),
            (None, "Installation, IQ/OQ and training", "Lot", 1, 220000),
        ],
        "spec": [
            ("A. Spectrometer", None, None, None),
            ("Optical resolution", "≤ 0.009", "nm", "No"), ("Elements measured simultaneously", "≥ 70", "", "No"), ("Sample throughput", "≥ 120", "samples/h", "No"),
            ("Plasma viewing", "Dual view (axial and radial)", "", "Yes"),
            ("B. General", None, None, None),
            ("Warranty", "≥ 24", "months", "No"), ("Delivery period", "≤ 70", "days", "No"),
        ],
        "vendors": [],
    },
]

thin = Side(style="thin", color="A0A8A5")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)


def rnd_for(*keys) -> random.Random:
    return random.Random(int(hashlib.md5("|".join(keys).encode()).hexdigest()[:8], 16))


def inr(v: float) -> str:
    whole, frac = f"{v:.2f}".split(".")
    neg = whole.startswith("-")
    whole = whole.lstrip("-")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:]); head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    return f"{'-' if neg else ''}{whole}.{frac}"


def eur(v: float) -> str:
    return f"{v:,.2f}"


def nice(v: float, like: float) -> str:
    s = str(like)
    if like >= 1000:
        return f"{int(round(v / 100.0) * 100):,}"
    if "." in s:
        decimals = len(s.split(".")[1])
        return f"{v:.{decimals}f}"
    return str(int(round(v)))


def offered_value(req: str, unit: str, rnd: random.Random) -> str:
    r = req.strip()
    m = re.match(r"^(≥|≤)\s*([\d,.]+)$", r)
    if m:
        num = float(m.group(2).replace(",", ""))
        if unit == "%" and m.group(1) == "≥":
            v = num + (100 - num) * rnd.uniform(0.2, 0.7)   # percentages cannot exceed 100
        else:
            v = num * (rnd.uniform(1.03, 1.14) if m.group(1) == "≥" else rnd.uniform(0.84, 0.96))
        txt = nice(v, num) if num >= 1000 else nice(v, num if "." in m.group(2) else int(num))
        if m.group(1) == "≥" and float(txt.replace(",", "")) < num:
            txt = m.group(2)
        return f"{txt} {unit}".strip()
    r = re.sub(r"\s+(or better|min|or equivalent)$", "", r)
    return r


def vendor_lines(ev, v):
    """Return priced lines: (no, desc, unit, qty, rate, stated_amount)."""
    rnd = rnd_for(ev["code"], v["name"])
    lines = []
    for i, (_, desc, unit, qty, est) in enumerate(ev["boq"]):
        if i in v.get("missing", []):
            continue
        if "rates" in v:
            rate = v["rates"][i]
            if rate is None:
                continue
        else:
            rate = est * v.get("factor", 1.0) * rnd.uniform(0.94, 1.06)
            if v.get("currency") == "EUR":
                rate = round(rate / 90.0 / 10) * 10
            else:
                rate = round(rate, -3) if rate >= 100000 else round(rate, -2)
        q = v.get("qty", {}).get(i, qty)
        amt = q * rate + v.get("arith", {}).get(i, 0)
        lines.append((v.get("desc", {}).get(i, desc), unit, q, rate, amt, v.get("makes", {}).get(i, "")))
    for desc, unit, q, rate in v.get("extra", []):
        if v.get("currency") == "EUR":
            rate = round(rate / 90.0 / 10) * 10
        lines.append((desc, unit, q, rate, q * rate, v.get("makes", {}).get("extra", "")))
    return lines


def tech_values(ev, v):
    rnd = rnd_for(ev["code"], v["name"], "tech")
    out = []
    for name, req, unit, _ in ev["spec"]:
        if req is None:
            out.append((name, None))
            continue
        if name in ("Warranty", "Delivery period"):
            continue
        out.append((name, v.get("tech", {}).get(name, offered_value(req, unit or "", rnd))))
    return out


def styles():
    s = getSampleStyleSheet()
    s["Normal"].fontName = FONT; s["Normal"].fontSize = 9; s["Normal"].leading = 12
    s["Title"].fontName = FONT_B; s["Title"].fontSize = 15
    return s


def pdf_table(data, widths, header="#2B3A36"):
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#8A9692")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(header)),
                           ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("FONTNAME", (0, 0), (-1, -1), FONT), ("FONTNAME", (0, 0), (-1, 0), FONT_B),
                           ("FONTSIZE", (0, 0), (-1, -1), 8), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    return t


# ------------------------------------------------------------------------------------------------
# Writers
# ------------------------------------------------------------------------------------------------
def issued(date: str) -> dt.datetime:
    day, month, year = map(int, date.split("-"))
    return dt.datetime(year, month, day, 10, 30)


def stamp_xlsx(wb, author: str, title: str, subject: str, date: str) -> None:
    p = wb.properties
    p.creator = p.lastModifiedBy = author
    p.title, p.subject = title, subject
    p.created = p.modified = issued(date)


def write_boq(ev, out: Path):
    site, _ = SITES[ev["site"]]
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "BOQ"
    for r in [["BILL OF QUANTITIES"], [f"Project: {ev['title']} - {site}"], [f"Owner: {BUYER}"], [f"RFQ No: {ev['rfq']}    Date: {ev['date']}"], []]:
        ws.append(r)
    ws.append(["Item No.", "Description", "Unit", "Qty", "Estimated Rate (INR)", "Estimated Amount (INR)"])
    hr = ws.max_row
    for c in range(1, 7):
        cell = ws.cell(hr, c); cell.font = Font(bold=True, color="FFFFFF"); cell.fill = PatternFill("solid", fgColor="0D4A3A")
        cell.border = BORDER; cell.alignment = Alignment(wrap_text=True, vertical="center")
    total = 0
    for n, (section, desc, unit, qty, rate) in enumerate(ev["boq"], 1):
        if section:
            ws.append(["", section]); ws.cell(ws.max_row, 2).font = Font(bold=True)
        ws.append([str(n), desc, unit, qty, rate, qty * rate]); total += qty * rate
        for c in range(1, 7):
            ws.cell(ws.max_row, c).border = BORDER
        ws.cell(ws.max_row, 5).number_format = ws.cell(ws.max_row, 6).number_format = "#,##0"
    ws.append(["", "Total estimated value (excl. GST)", "", "", "", total])
    ws.cell(ws.max_row, 2).font = Font(bold=True); ws.cell(ws.max_row, 6).number_format = "#,##0"
    for r in [[], ["Notes:"], [f"1. {ev['delivery_note']}"], ["2. Bidders shall quote for all items; partial offers will be loaded at the highest competing rate."],
              [f"3. Technical specification {ev['spec_no']} applies."]]:
        ws.append(r)
    for col, w in zip("ABCDEF", (9, 78, 8, 8, 20, 22)):
        ws.column_dimensions[col].width = w
    stamp_xlsx(wb, BUYER, f"Bill of quantities {ev['rfq']}", ev['title'], ev['date'])
    wb.save(out / f"BOQ_{ev['code']}.xlsx")


def write_spec(ev, out: Path):
    s = styles()
    site, _ = SITES[ev["site"]]
    doc = SimpleDocTemplate(str(out / f"{ev['spec_no'].split()[0]}_Technical_Specification.pdf"), pagesize=A4,
                            leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"Technical specification {ev['spec_no']}", author=BUYER, subject=ev['title'], creator=BUYER)
    story = [Paragraph(f"TECHNICAL SPECIFICATION {ev['spec_no']}", s["Title"]), Paragraph(f"{ev['title']} - {site} | Owner: {BUYER}", s["Normal"]), Spacer(1, 6)]
    for n, para in enumerate(ev["intro"], 1):
        story.append(Paragraph(f"{n}. {para}", s["Normal"]))
    story += [Paragraph(f"{len(ev['intro']) + 1}. Parameters marked critical are mandatory. A deviation on any critical parameter makes the bid technically non-responsive.", s["Normal"]), Spacer(1, 8)]
    data = [["Parameter", "Requirement", "Unit", "Critical"]] + [[n, r or "", u or "", c or ""] for n, r, u, c in ev["spec"]]
    t = pdf_table(data, [72 * mm, 52 * mm, 24 * mm, 22 * mm])
    t.setStyle(TableStyle([sty for r, (n, req, _, _) in enumerate(ev["spec"], 1) if req is None for sty in
                           (("SPAN", (0, r), (-1, r)), ("BACKGROUND", (0, r), (-1, r), colors.HexColor("#E4EFEA")), ("FONTNAME", (0, r), (-1, r), FONT_B))]))
    story += [t, Spacer(1, 8), Paragraph("Inspection: stage inspection and FAT at the vendor's works, witnessed by the owner. Documentation: GA drawings, datasheets, ITP and O&M manuals.", s["Normal"])]
    doc.build(story)


def money_fmt(v, cur):
    return eur(v) if cur == "EUR" else inr(v)


def totals(v, lines):
    sub = sum(l[4] for l in lines)
    rows = [("Sub Total", sub)]
    if v.get("currency", "INR") == "INR":
        gst = round(sub * 0.18, 2)
        rows += [("GST @ 18%", gst), ("Grand Total", sub + gst + v.get("gt_error", 0))]
    else:
        rows[0] = ("Total ex-works (EUR)", sub)
    return rows


def write_pdf_quote(ev, v, out: Path):
    s = styles()
    site, addr = SITES[ev["site"]]
    cur = v.get("currency", "INR")
    doc = SimpleDocTemplate(str(out / v["file"]), pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
                            title=f"Quotation {v['ref']}", author=v["name"], subject=ev['rfq'], creator=v["name"])
    story = [Paragraph(f"<b>{v['name'].upper()}</b>", s["Title"]), Paragraph(v["address"], s["Normal"]), Spacer(1, 8),
             Paragraph(f"Quotation No: {v['ref']}", s["Normal"]), Paragraph(f"Date: {v['date']}", s["Normal"]), Spacer(1, 4),
             Paragraph("To:", s["Normal"]), Paragraph(BUYER, s["Normal"]), Paragraph(f"{site}, {addr}", s["Normal"]), Spacer(1, 4),
             Paragraph(f"Subject: Techno-commercial offer - {ev['title']}, your RFQ {ev['rfq']}", s["Normal"]),
             Paragraph("Dear Sir, we thank you for your enquiry and are pleased to submit our offer as below.", s["Normal"]), Spacer(1, 6)]
    lines = vendor_lines(ev, v)
    data = [["Sr. No.", "Description", "Qty", "Unit", f"Unit Price ({cur})", f"Amount ({cur})"]]
    for n, (desc, unit, q, rate, amt, _) in enumerate(lines, 1):
        data.append([str(n), Paragraph(desc, s["Normal"]), f"{q:g}", unit, money_fmt(rate, cur), money_fmt(amt, cur)])
    for label, value in totals(v, lines):
        data.append(["", label, "", "", "", money_fmt(value, cur)])
    story += [pdf_table(data, [14 * mm, 82 * mm, 12 * mm, 12 * mm, 28 * mm, 30 * mm]), Spacer(1, 8), Paragraph("<b>Technical Particulars (Offered)</b>", s["Normal"])]
    tech = [[k, val] for k, val in tech_values(ev, v) if val is not None]
    story += [pdf_table([["Parameter", "Offered"]] + tech, [85 * mm, 60 * mm]), Spacer(1, 8), Paragraph("<b>Commercial Terms</b>", s["Normal"])]
    for line in v["terms"]:
        story.append(Paragraph(line, s["Normal"]))
    story += [Spacer(1, 10), Paragraph("Thanking you,", s["Normal"]), Paragraph(f"For {v['name']}", s["Normal"]), Paragraph("Authorised Signatory", s["Normal"])]
    doc.build(story)


def write_xlsx_quote(ev, v, out: Path):
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Commercial Offer"
    cur = v.get("currency", "INR")
    for r in [[v["name"].upper()], [v["address"]], [f"Quotation No: {v['ref']}", "", "", "", f"Date: {v['date']}"],
              [f"Kind Attn: Capex Sourcing, {BUYER}"], [f"Ref: Your RFQ {ev['rfq']} - {ev['title']}"], [],
              ["S.No", "Item Description", "Make", "Qty", "UOM", f"Unit Rate ({cur})", f"Amount ({cur})"]]:
        ws.append(r)
    for c in range(1, 8):
        ws.cell(ws.max_row, c).font = Font(bold=True); ws.cell(ws.max_row, c).fill = PatternFill("solid", fgColor="DCE8E3")
    lines = vendor_lines(ev, v)
    for n, (desc, unit, q, rate, amt, make) in enumerate(lines, 1):
        ws.append([n, desc, make or "Standard", q, unit, rate, amt])
    labels = {"Sub Total": "Total (Excl. GST)", "GST @ 18%": "GST 18%", "Grand Total": "Total incl. GST"}
    for label, value in totals(v, lines):
        ws.append(["", labels.get(label, label), "", "", "", "", round(value, 2)])
    ws.append([])
    for line in ["Terms & Conditions", *v["terms"], f"For {v['name']}"]:
        ws.append([line])
    ws.column_dimensions["B"].width = 70
    for col in "CFG":
        ws.column_dimensions[col].width = 18
    ts = wb.create_sheet("Technical Particulars"); ts.append(["Parameter", "Specified", "Offered", "Remarks"])
    specs = {n: (r, u) for n, r, u, _ in ev["spec"]}
    for name, val in tech_values(ev, v):
        if val is None:
            ts.append([name.split(". ", 1)[-1]])
        else:
            r, u = specs[name]
            ts.append([name, f"{r} {u}".strip(), val, "Complied" if not re.search(r"not offered|as per", val, re.I) else ""])
    ts.column_dimensions["A"].width = 38; ts.column_dimensions["C"].width = 32
    stamp_xlsx(wb, v["name"], f"Commercial offer {v['ref']}", ev['rfq'], v["date"])
    wb.save(out / v["file"])


def write_docx_quote(ev, v, out: Path):
    d = docx.Document(); d.styles["Normal"].font.size = Pt(10)
    cur = v.get("currency", "INR")
    site, addr = SITES[ev["site"]]
    d.add_heading(v["name"], level=1)
    for line in [v["address"], f"Offer Ref: {v['ref']}", f"Date: {v['date']}", "To", BUYER, f"{site}, {addr}", "",
                 f"Sub: Quotation for {ev['title']} against RFQ {ev['rfq']}", "Thank you for your enquiry. We are pleased to quote our most competitive prices as under."]:
        d.add_paragraph(line)
    t = d.add_table(rows=1, cols=6); t.style = "Table Grid"
    sym = "Rs." if cur == "INR" else cur
    for i, h in enumerate(["Sl. No.", "Description", "Qty", "Unit", f"Unit Price ({sym})", f"Total ({sym})"]):
        t.rows[0].cells[i].text = h
    lines = vendor_lines(ev, v)
    for n, (desc, unit, q, rate, amt, _) in enumerate(lines, 1):
        cells = t.add_row().cells
        for i, val in enumerate([str(n), desc, f"{q:g}", unit, money_fmt(rate, cur), money_fmt(amt, cur)]):
            cells[i].text = val
    for label, value in totals(v, lines):
        cells = t.add_row().cells; cells[1].text = label; cells[5].text = money_fmt(value, cur)
    d.add_paragraph(""); d.add_paragraph("Technical Data Sheet")
    tt = d.add_table(rows=1, cols=2); tt.style = "Table Grid"
    tt.rows[0].cells[0].text = "Parameter"; tt.rows[0].cells[1].text = "Offered"
    for k, val in tech_values(ev, v):
        if val is None:
            continue
        cells = tt.add_row().cells; cells[0].text = k; cells[1].text = val
    d.add_paragraph(""); d.add_paragraph("Commercial Terms")
    for line in v["terms"]:
        d.add_paragraph(line)
    d.add_paragraph(""); d.add_paragraph(f"For {v['name']}"); d.add_paragraph("Authorised Signatory")
    cp = d.core_properties
    cp.author = cp.last_modified_by = v["name"]
    cp.title, cp.subject, cp.comments, cp.keywords = f"Techno-commercial offer {v['ref']}", ev['rfq'], "", ""
    cp.created = cp.modified = issued(v["date"])
    cp.revision = 2
    d.save(out / v["file"])


def main():
    if ROOT.exists():
        for p in ROOT.iterdir():
            if p.is_dir():
                shutil.rmtree(p)
            elif p.suffix in {".pdf", ".xlsx", ".docx"}:
                p.unlink()
    for ev in EVENTS:
        out = ROOT / ev["code"]
        out.mkdir(parents=True, exist_ok=True)
        write_boq(ev, out)
        write_spec(ev, out)
        for v in ev["vendors"]:
            {"pdf": write_pdf_quote, "xlsx": write_xlsx_quote, "docx": write_docx_quote}[v["fmt"]](ev, v, out)
        print(ev["code"], sorted(p.name for p in out.iterdir()))


if __name__ == "__main__":
    main()
