#!/usr/bin/env python3
"""Extract one fixed table from the user's source PDF for manual review."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone, timedelta
from pathlib import Path
from csv_to_json import FIELDS

PATTERN = re.compile(r'(○?[^\s○\d]+)\s+([\d,]+)\s+(\d+(?:\.\d+)?)')


def extract(source, output):
    source = Path(source)
    result = subprocess.run(['pdftotext', '-f', '11', '-l', '11', '-layout', str(source), '-'], check=True, capture_output=True, text=True)
    page = result.stdout
    if page.count('令和 ４ 年 産') != 1:
        raise ValueError('対象の年産見出しを特定できません')
    lower = page.split('令和 ４ 年 産', 1)[1]
    if '岐阜県農産園芸課調べ' not in lower:
        raise ValueError('対象の注記を特定できません')
    rows = [PATTERN.findall(line) for line in lower.splitlines()]
    rows = [row for row in rows if row]
    if len(rows) != 19 or any(len(row) != 4 for row in rows):
        raise ValueError('表の行数または年ごとの列数が想定と異なります。手作業で確認してください')
    for idx, expected in ((11, 'その他'), (12, '計'), (16, 'その他'), (17, '計'), (18, '計')):
        if any(value[0] != expected for value in rows[idx]):
            raise ValueError(f'{idx + 1}行の集計項目が想定と異なります')
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    (output / 'page11.txt').write_text(page, encoding='utf-8')
    with (output / 'raw.csv').open('x', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        for index, row in enumerate(rows):
            group = 'うるち' if index <= 12 else 'もち' if index <= 17 else '全体'
            kind = 'other' if index in (11, 16) else 'subtotal' if index in (12, 17) else 'total' if index == 18 else 'item'
            for offset, (raw_name, area, share) in enumerate(row):
                name = '小計' if kind == 'subtotal' else '合計' if kind == 'total' else raw_name.removeprefix('○')
                writer.writerow({'year': 2022 + offset, 'group': group, 'name': name, 'kind': kind,
                                 'recommended': 'yes' if raw_name.startswith('○') else 'no', 'area': area, 'share': share,
                                 'page': 11, 'position': f'下段表{index + 1}行・{offset + 1}年目'})
    info = {'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'pdf_page': 11,
            'printed_page': 10, 'table': '下段・令和4〜7年産', 'extracted_at': datetime.now(timezone(timedelta(hours=9))).isoformat(timespec='seconds'),
            'tool': 'pdftotext -layout', 'status': '未照合', 'source_url': '未確認', 'retrieved_at': '未確認', 'license': '未確認',
            'notes': '○は奨励品種。作付面積・比率は岐阜県農産園芸課調べ。表の値と注記は原本画像で照合する。'}
    (output / 'provenance.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(rows) * 4

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf'); parser.add_argument('output')
    args = parser.parse_args()
    try:
        count = extract(args.pdf, args.output)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'抽出失敗: {error}\n')
    print(f'{count}行を抽出しました。原本と照合してください: {args.output}')
