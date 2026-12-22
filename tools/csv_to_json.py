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
    missing = config.get('missing')
    if missing is not None:
        if not isinstance(missing, dict) or set(missing) != {'start', 'end', 'symbols', 'unlisted'} or not all(type(missing[k]) is int for k in ('start', 'end')) or not 1 <= missing['start'] <= missing['end'] <= 9999 or not isinstance(missing['unlisted'], list) or not isinstance(missing['symbols'], dict) or any(not isinstance(k, str) or not isinstance(v, str) or not v.strip() for k, v in missing['symbols'].items()):
            raise ValueError('欠損設定が不正です')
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
            if missing is not None and not missing['start'] <= int(row['year']) <= missing['end']:
                raise ValueError(f'{lineno}行: 年が対象範囲外です')
            used.add(entity['id'])
            for metric in metrics:
                raw = row[metric['column']].strip()
                is_missing = missing is not None and (raw == '' or raw in missing['symbols'])
                if is_missing:
                    number = None
                else:
                    if not re.fullmatch(r'[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?', raw):
                        raise ValueError(f'{lineno}行: {metric["column"]}は数値ではありません: {raw!r}')
                    number = float(raw.replace(',', ''))
                    if not math.isfinite(number):
                        raise ValueError(f'{lineno}行: 有限数ではありません')
                    if number < 0:
                        print(f'警告: {lineno}行 {metric["column"]} が負値です: {number}', file=sys.stderr)
                record_key = (int(row['year']), entity['id'], metric['id'])
                if record_key in seen:
                    raise ValueError(f'{lineno}行: 年・対象・指標が重複しています')
                seen.add(record_key)
                record = {'time': record_key[0], 'entity': entity['id'], 'metric': metric['id'], 'value': None if is_missing else int(number) if number.is_integer() else number}
                if is_missing:
                    record.update(status='blank' if raw == '' else 'symbol', raw=raw)
                    if raw:
                        record['meaning'] = missing['symbols'][raw]
                records.append(record)
    if not records:
        raise ValueError('記録がありません')
    if missing is not None:
        unlisted = set()
        for entry in missing['unlisted']:
            if not isinstance(entry, dict) or set(entry) != {'year', 'entity'} or type(entry['year']) is not int or not missing['start'] <= entry['year'] <= missing['end'] or entry['entity'] not in used:
                raise ValueError('未掲載の指定が不正です')
            pair = (entry['year'], entry['entity'])
            if pair in unlisted:
                raise ValueError('未掲載の指定が重複しています')
            unlisted.add(pair)
        for entity_id in sorted(used):
            for year in range(missing['start'], missing['end'] + 1):
                for metric in metrics:
                    key = (year, entity_id, metric['id'])
                    if (year, entity_id) in unlisted:
                        if key in seen:
                            raise ValueError('未掲載とCSVの記録が重複しています')
                        records.append({'time': year, 'entity': entity_id, 'metric': metric['id'], 'value': None, 'status': 'unlisted'})
                    elif key not in seen:
                        raise ValueError(f'{year}年 {entity_id} の記録または未掲載指定がありません')
    history = {}
    for record in records:
        if record['value'] is not None:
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
