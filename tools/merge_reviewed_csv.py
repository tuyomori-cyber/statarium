#!/usr/bin/env python3
"""Combine explicitly selected, reviewed CSVs without changing their inputs."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
from csv_to_json import FIELDS


def merge(inputs, output):
    paths = [Path(path) for path in inputs]
    if not paths or len({str(path.resolve()) for path in paths}) != len(paths):
        raise ValueError('入力がないか重複しています')
    rows, seen, provenance = [], set(), []
    for path in paths:
        with path.open(encoding='utf-8-sig', newline='') as stream:
            reader = csv.DictReader(stream)
            if reader.fieldnames is None or len(reader.fieldnames) != len(set(reader.fieldnames)) or set(reader.fieldnames) != set(FIELDS):
                raise ValueError(f'{path}: CSV列が一致しません')
            count = 0
            for row in reader:
                if None in row or any(row[k] is None for k in FIELDS) or any(not row[k].strip() for k in ('year', 'group', 'name', 'kind', 'page', 'position')):
                    raise ValueError(f'{path}: 行が不正です')
                if not row['year'].isascii() or not row['year'].isdigit() or not 1 <= int(row['year']) <= 9999:
                    raise ValueError(f'{path}: 年が不正です')
                key = (int(row['year']), row['group'].strip(), row['name'].strip())
                if key in seen:
                    raise ValueError(f'{path}: 年・区分・対象が重複しています: {key}')
                seen.add(key); rows.append(row); count += 1
            if not count:
                raise ValueError(f'{path}: データ行がありません')
        provenance.append({'path': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'rows': count})
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    with (output / 'reviewed.csv').open('x', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader(); writer.writerows(rows)
    info = {'inputs': provenance, 'status': '入力は利用者が照合済みとして明示、結合後の単位・定義等の確認が必要'}
    (output / 'provenance.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reviewed', nargs='+', required=True, help='原本照合済みのCSV（単位・定義も結合前に確認）')
    parser.add_argument('--output', required=True, help='新規出力フォルダ')
    parser.add_argument('--confirm-compatible', action='store_true', help='原本照合と単位・統計定義の整合性を人が確認済み')
    args = parser.parse_args()
    if not args.confirm_compatible:
        parser.error('各CSVの原本照合と単位・統計定義の整合性を確認し、--confirm-compatible を指定してください')
    try:
        print(f'{merge(args.reviewed, args.output)}行を結合しました。単位・定義と出所を確認してください。')
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(1, f'結合失敗: {error}\n')


if __name__ == '__main__':
    main()
