"""기존 월급분담표의 전월 비교 수식과 표시 형식을 복원한다. 실행은 python3 split_comparison.py."""
from string import ascii_uppercase

from layout import MONTH_FMT
from styling import BASE_FONT, FONT_FAMILY, NAVY_HEAD, PAGE_BG, WHITE

TAB = "월급분담표"
DELTA = '[Red]"▲ "#,##0;[Blue]"▼ "#,##0;"동일";@'


def comparison(row, letter, actual, manual, source):
    # 이번 달과 전월에 같은 거래 분류를 적용하고, 예산만 있는 달은 비교하지 않는다.
    if not source.startswith("=IF(COUNTIFS(") or "$B$1" not in source:
        raise ValueError(f"{actual}{row} 내역 수식 확인")
    previous = source[1:].replace("$B$1", "$K$1")
    entry = f"INDEX({letter}$29:{letter}$79,MATCH($K$1,$A$29:$A$79,0))"
    a, m = f"{actual}{row}", f"{manual}{row}"
    return (f'=LET(cur,IF(ISNUMBER({m}),{m},IF(ISNUMBER({a}),{a},"")),'
            f'prior,IFNA(IF(ISBLANK({entry}),"",{entry}),""),prev,IF(ISNUMBER(prior),prior,{previous}),'
            'IF(ISNUMBER(cur),IF(ISNUMBER(prev),ROUND(cur-prev,0),"전월 미기록"),'
            'IF(ISNUMBER(prev),"당월 미기록","—")))')


def requests_for(sheet_id, rows):
    requests = []

    def write(row, column, value, pattern=None, header=False):
        fmt = {"horizontalAlignment": "CENTER", "verticalAlignment": "MIDDLE", "wrapStrategy": "WRAP",
               "backgroundColor": NAVY_HEAD if header else PAGE_BG,
               "textFormat": {"fontFamily": FONT_FAMILY, "fontSize": BASE_FONT, "bold": header}}
        if header:
            fmt["textFormat"]["foregroundColor"] = WHITE
        if pattern:
            fmt["numberFormat"] = {"type": "NUMBER", "pattern": pattern}
        key = "formulaValue" if value.startswith("=") else "stringValue"
        cell = {"userEnteredValue": {key: value}, "userEnteredFormat": fmt}
        requests.append({"updateCells": {
            "start": {"sheetId": sheet_id, "rowIndex": row - 1, "columnIndex": ascii_uppercase.index(column)},
            "rows": [{"values": [cell]}], "fields": "userEnteredValue,userEnteredFormat"}})

    write(1, "J", "비교 월", header=True)
    write(1, "K", "=IF(MOD(B1,100)=1,B1-89,B1-1)", MONTH_FMT)
    write(2, "J", "월별 입력과 내역만 비교합니다. 기본 예산은 제외합니다.")
    for header, dest in [(4, "F"), (16, "L")]:
        write(header, dest, "전월 대비 (원)", header=True)
        col = ascii_uppercase.index(dest)
        requests.append({"updateDimensionProperties": {
            "range": {"sheetId": sheet_id, "dimension": "COLUMNS", "startIndex": col, "endIndex": col + 1},
            "properties": {"pixelSize": 160}, "fields": "pixelSize"}})
    letters = iter(ascii_uppercase[1:])
    for first, last, actual, manual, dest in [(5, 15, "C", "D", "F"), (17, 24, "C", "D", "F"), (17, 22, "J", "K", "L")]:
        for row in range(first, last + 1):
            source = rows[row - 1][ascii_uppercase.index(actual)]
            write(row, dest, comparison(row, next(letters), actual, manual, source), DELTA)
    return requests


if __name__ == "__main__":
    from googleapiclient.discovery import build
    from auth import get_credentials
    from deploy_script import SPREADSHEET_ID_FILE

    sheets = build("sheets", "v4", credentials=get_credentials()).spreadsheets()
    sid = SPREADSHEET_ID_FILE.read_text().strip()
    meta = sheets.get(spreadsheetId=sid, ranges=[f"{TAB}!A1:L24"], fields="sheets(properties(sheetId))").execute()
    values = sheets.values().get(spreadsheetId=sid, range=f"{TAB}!A1:L24", valueRenderOption="FORMULA").execute()
    requests = requests_for(meta["sheets"][0]["properties"]["sheetId"], values["values"])
    sheets.batchUpdate(spreadsheetId=sid, body={"requests": requests}).execute()
