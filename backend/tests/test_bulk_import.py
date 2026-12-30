from __future__ import annotations

import io
import os
import tempfile

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["DB_MODE"] = "sqlite"

import openpyxl  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402


def test_bulk_csv_and_xlsx_import_into_inventory():
    c = TestClient(app)
    reg = c.post("/api/auth/register", json={
        "email": "bulk_import@kb.test",
        "password": "Password123!",
        "full_name": "Bulk Owner",
        "store_name": "Bulk Kirana",
    }).json()
    h = {"Authorization": f"Bearer {reg['access_token']}"}

    # 1. Quoted CSV with DD/MM/YYYY date
    csv_text = 'name,quantity,selling_price,purchase_price,expiry_date,supplier\n"Tata Salt, Iodized",25,28,20,30/06/2027,Tata\nAmul Milk 500ml,40,30,24,05/01/2027,Amul\n'
    p1 = c.post("/api/imports/parse-file", headers=h, files={"file": ("items.csv", csv_text.encode("utf-8"), "text/csv")})
    assert p1.status_code == 200, p1.text
    assert p1.json()["total_rows"] == 2
    assert p1.json()["rows"][0]["name"] == "Tata Salt, Iodized"

    # 2. Excel .xlsx upload parse
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["name", "quantity", "selling_price", "purchase_price", "sku"])
    ws.append(["Maggi Noodles", 50, 14, 11, "MAG-1"])
    ws.append(["Parle-G Biscuit", 80, 10, 8, "PAR-1"])
    ws.append(["Bad Negative Item", -5, 10, 8, "BAD-1"])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    p2 = c.post(
        "/api/imports/parse-file",
        headers=h,
        files={"file": ("bulk.xlsx", buf.read(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert p2.status_code == 200, p2.text
    assert p2.json()["total_rows"] == 3

    # 3. Bulk import XLSX rows into Inventory (2 valid, 1 rejected negative qty)
    imp = c.post("/api/imports", headers=h, json={
        "dataset_type": "inventory",
        "file_name": "bulk.xlsx",
        "mode": "append",
        "rows": p2.json()["rows"],
    })
    assert imp.status_code == 200, imp.text
    assert imp.json()["imported"] == 2
    assert imp.json()["rejected_count"] == 1

    # 4. Also import the CSV rows -> total 4 in Inventory!
    imp2 = c.post("/api/imports", headers=h, json={
        "dataset_type": "inventory",
        "file_name": "items.csv",
        "mode": "append",
        "rows": p1.json()["rows"],
    })
    assert imp2.status_code == 200 and imp2.json()["imported"] == 2

    # 5. Confirm all 4 imported items appear immediately in Inventory!
    prods = c.get("/api/products", headers=h).json()
    assert prods["total"] == 4
    names = {p["name"] for p in prods["items"]}
    assert "Tata Salt, Iodized" in names
    assert "Maggi Noodles" in names
    assert "Parle-G Biscuit" in names
    assert "Amul Milk 500ml" in names
