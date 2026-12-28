import pytest

from split_comparison import DELTA, requests_for


def test_comparison_uses_actuals_and_monthly_columns():
    rows = [[""] * 12 for _ in range(24)]
    for row in rows:
        row[2] = '=IF(COUNTIFS(A:A,$B$1),1,"")'
        row[9] = '=IF(COUNTIFS(B:B,$B$1),2,"")'
    cells = {}
    for request in requests_for(2840, rows):
        if "updateCells" in request:
            update = request["updateCells"]
            start = update["start"]
            cells[start["rowIndex"] + 1, start["columnIndex"]] = update["rows"][0]["values"][0]
    assert sum(c["userEnteredFormat"].get("numberFormat", {}).get("pattern") == DELTA for c in cells.values()) == 25
    assert "INDEX(T$29" in cells[24, 5]["userEnteredValue"]["formulaValue"]
    wife = cells[20, 11]["userEnteredValue"]["formulaValue"]
    assert "INDEX(X$29" in wife and "COUNTIFS(B:B,$K$1)" in wife and "J20" in wife
    rows[19][9] = ""
    with pytest.raises(ValueError, match="J20"):
        requests_for(2840, rows)
