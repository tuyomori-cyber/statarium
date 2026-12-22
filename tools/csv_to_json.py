#!/usr/bin/env python3
"""Convert a reviewed CSV using an explicit configuration; never overwrite output."""
import argparse
import csv
import json
import math
import re
import sys
from pathlib import Path

FIELDS = ('year', 'group', 'name', 'kind', 'recommended', 'area', 'share', 'page', 'position')
KINDS = {'item', 'other', 'subtotal', 'total'}


def convert(csv_path, config_path, output):
    config = json.loads(Path(config_path).read_text(encoding='utf-8'))
    meta = config['meta']
    if not all(isinstance(meta.get(k), str) and meta[k].strip() for k in ('id', 'title')) or meta.get('chartType') != 'bar-race' or meta.get('timeGranularity') != 'year':
        raise ValueError('メタデータが不正です')
    metrics = config['metrics']
    metric_ids = set()
    for metric in metrics:
        if not all(isinstance(metric.get(k), str) and metric[k].strip() for k in ('id', 'name', 'unit', 'column')) or metric['id'] in metric_ids or metric['column'] not in ('area', 'share'):
            raise ValueError('指標定義が不正です')
        metric_ids.add(metric['id'])
    if meta.get('chart', {}).get('metric') not in metric_ids:
        raise ValueError('描画指標が存在しません')
    mapping = {}
    ids = set()
    for entity in config['entities']:
        key = (entity.get('group'), entity.get('source_name'))
        if not all(isinstance(x, str) and x.strip() for x in key) or not isinstance(entity.get('id'), str) or not entity['id'].strip() or not isinstance(entity.get('name'), str) or not entity['name'].strip() or entity.get('kind') not in KINDS or key in mapping or entity['id'] in ids:
            raise ValueError('対象対応表が不正または重複しています')
        mapping[key] = entity
        ids.add(entity['id'])
    records, seen, used = [], set(), set()
    with Path(csv_path).open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames is None or len(reader.fieldnames) != len(set(reader.fieldnames)) or set(FIELDS) - set(reader.fieldnames):
            raise ValueError('CSVの列が不足または重複しています')
        for lineno, row in enumerate(reader, 2):
            if None in row or any(row[k] is None for k in FIELDS):
                raise ValueError(f'{lineno}行: 列数が不正です')
            key = (row['group'].strip(), row['name'].strip())
            entity = mapping.get(key)
            if not entity or row['kind'] != entity['kind']:
                raise ValueError(f'{lineno}行: 対象または種別が未定義です')
            if not row['year'].isascii() or not row['year'].isdigit() or not 1 <= int(row['year']) <= 9999:
                raise ValueError(f'{lineno}行: 年が不正です')
            if row['recommended'] not in ('yes', 'no') or not row['page'].isdigit() or not row['position'].strip():
                raise ValueError(f'{lineno}行: 原表の記録が不正です')
            used.add(entity['id'])
            for metric in metrics:
                raw = row[metric['column']].strip()
                if not re.fullmatch(r'[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?', raw):
                    raise ValueError(f'{lineno}行: {metric["column"]}は数値ではありません: {raw!r}')
                raw = raw.replace(',', '')
                try:
                    number = float(raw)
                except ValueError:
                    raise ValueError(f'{lineno}行: {metric["column"]}は数値ではありません: {raw!r}') from None
                if not math.isfinite(number):
                    raise ValueError(f'{lineno}行: 有限数ではありません')
                if number < 0:
                    print(f'警告: {lineno}行 {metric["column"]} が負値です: {number}', file=sys.stderr)
                record_key = (int(row['year']), entity['id'], metric['id'])
                if record_key in seen:
                    raise ValueError(f'{lineno}行: 年・対象・指標が重複しています')
                seen.add(record_key)
                records.append({'time': record_key[0], 'entity': entity['id'], 'metric': metric['id'], 'value': int(number) if number.is_integer() else number})
    if not records:
        raise ValueError('記録がありません')
    history = {}
    for record in records:
        history.setdefault((record['entity'], record['metric']), []).append((record['time'], record['value']))
    for key, values in history.items():
        for (year1, value1), (year2, value2) in zip(sorted(values), sorted(values)[1:]):
            if value1 != 0 and abs(value2) > abs(value1) * 2:
                print(f'警告: {key} の {year1}〜{year2} に大きな増加があります。原本を確認してください。', file=sys.stderr)
    data = {'entities': [{k: e[k] for k in ('id', 'name', 'kind')} for e in config['entities'] if e['id'] in used],
            'metrics': [{k: m[k] for k in ('id', 'name', 'unit')} for m in metrics], 'records': records}
    target = Path(output)
    target.mkdir(parents=True, exist_ok=False)
    for name, content in (('meta.json', meta), ('data.json', data)):
        with (target / name).open('x', encoding='utf-8') as stream:
            json.dump(content, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write('\n')
    return len(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv')
    parser.add_argument('config')
    parser.add_argument('output', help='新規作成する出力ディレクトリ')
    args = parser.parse_args()
    try:
        count = convert(args.csv, args.config, args.output)
    except (ValueError, KeyError, OSError, TypeError) as error:
        parser.exit(1, f'変換失敗: {error}\n')
    print(f'{count}件の記録を出力しました: {args.output}')


if __name__ == '__main__':
    main()
