"""
Builds lib/data/statssa-areas.json from STATSSA's area code list (D127).

The QCTO's data loading specification, column AG: the STATSSA area code is
"selected from the code list provided by STATSSA", is determined by the
learner's home address and agrees with the province in column AF. The list is
published as an .xls; the platform ships a compact copy so the enrolment form
can offer it by province.

Run when STATSSA publishes a new list:

    py scripts/build-statssa-areas.py "<path to STATSSA_AreaCodes.xls>"

Needs xlrd (installed). Each row of the output is
[code, area, town, local municipality, province code].
"""

import json
import sys
from pathlib import Path

import xlrd

# The QCTO's province codes (lib/learner-codes.ts, PROVINCE_CODES).
PROVINCES = {
    "Western Cape": "1",
    "Eastern Cape": "2",
    "Northern Cape": "3",
    "Free State": "4",
    "KwaZulu-Natal": "5",
    "Kwazulu-Natal": "5",
    "KwaZulu Natal": "5",
    "North West": "6",
    "Gauteng": "7",
    "Mpumalanga": "8",
    "Limpopo": "9",
}


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Give the path to STATSSA_AreaCodes.xls.")
    sheet = xlrd.open_workbook(sys.argv[1]).sheet_by_index(0)
    header = [str(value).strip() for value in sheet.row_values(0)]
    expected = ["STATSSA_Area_Code", "Area", "Town", "Local Municipality", "District Municipality", "Province"]
    if header != expected:
        sys.exit(f"Unexpected columns: {header}")

    rows = []
    unknown = set()
    for index in range(1, sheet.nrows):
        code, area, town, municipality, _district, province = (str(v).strip() for v in sheet.row_values(index))
        if not code:
            continue
        province_code = PROVINCES.get(province)
        if province_code is None:
            unknown.add(province)
            continue
        rows.append([code, area, town, municipality, province_code])

    if unknown:
        sys.exit(f"Provinces not recognised: {sorted(unknown)}")

    out = Path(__file__).resolve().parent.parent / "lib" / "data" / "statssa-areas.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(rows)} areas written to {out} ({out.stat().st_size // 1024} KB).")


if __name__ == "__main__":
    main()
