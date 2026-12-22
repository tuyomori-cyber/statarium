#!/usr/bin/env python3
"""Format the selected upper table on page 11; output requires source review."""
import argparse
import csv
import json
import re
from pathlib import Path
from csv_to_json import FIELDS

ITEM = re.compile(r'^(○?[^\s○\d]+)\s+([\d,]+)\s+(\d+(?:\.\d+)?)$')
TOTAL = re.compile(r'^(小\s*計|合\s*計)\s+(?:([\d,]+)\s+)?(\d+(?:\.\d+)?)$')


def format_table(source, output):
    lines = Path(source).read_text(encoding='utf-8').splitlines()
    if len(lines) != 27 or '平 成 ３０ 年 産' not in lines[1] or '令和 ３ 年 産' not in lines[1] or '岐阜県農産園芸課調べ' not in lines[26]:
        raise ValueError('対象はPDF上11ページ上段の2018〜2021年産テキストです')
    rows = []
    for line_number in list(range(5, 16)) + list(range(18, 26)):
        line = lines[line_number - 1]
        boundaries = (0, 36, 61, 87, None) if line_number <= 15 else (0, 32, 66, 92, None)
        for col, (left, right) in enumerate(zip(boundaries, boundaries[1:])):
            cell = line[left:right].strip()
            if col == 0:
                cell = re.sub(r'^(うるち|もち)\s+', '', cell)
            if not cell:
                if col == 0 and line_number in (13, 14, 15):
                    continue
                raise ValueError(f'{line_number}行・{col + 1}列が空です。原本を確認してください')
            group = 'うるち' if line_number <= 19 else 'もち' if line_number <= 24 else '全体'
            if line_number in (19, 24, 25):
                match = TOTAL.fullmatch(cell)
                if not match:
                    raise ValueError(f'{line_number}行・{col + 1}列を解釈できません: {cell}')
                kind = 'total' if line_number == 25 else 'subtotal'
                name = '合計' if kind == 'total' else '小計'
                area, share = match.group(2) or '', match.group(3)
                if not area and (line_number, col) != (24, 0):
                    raise ValueError(f'{line_number}行・{col + 1}列の面積が空です')
                recommended = 'no'
            else:
                match = ITEM.fullmatch(cell)
                if not match:
                    raise ValueError(f'{line_number}行・{col + 1}列を解釈できません: {cell}')
                raw_name, area, share = match.groups()
                kind = 'other' if raw_name == 'その他' else 'item'
                name = raw_name.removeprefix('○')
                recommended = 'yes' if raw_name.startswith('○') else 'no'
            rows.append(dict(year=2018 + col, group=group, name=name, kind=kind, recommended=recommended,
                             area=area, share=share, page=11, position=f'上段テキスト{line_number}行・{col + 1}年目'))
    if len(rows) != 73:
        raise ValueError('想定した73件と一致しません')
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    with (output / 'raw.csv').open('x', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    (output / 'review.json').write_text(json.dumps({'source_text': str(source), 'status': '未照合',
        'notes': ['2018年もち小計の面積は原表で空欄', '原表に掲載のない品種は行を作らない', '原本画像と全セルを照合する']}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source'); parser.add_argument('output')
    args = parser.parse_args()
    try:
        count = format_table(args.source, args.output)
    except (ValueError, OSError) as error:
        parser.exit(1, f'整形失敗: {error}\n')
    print(f'{count}行を整形しました。原本と照合してください: {args.output}')
