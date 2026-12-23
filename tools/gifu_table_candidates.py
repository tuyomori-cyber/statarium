#!/usr/bin/env python3
"""List candidate year headings or format an explicitly selected supported table."""
import argparse
import csv
import hashlib
import json
import re
import tempfile
import unicodedata
from pathlib import Path
from csv_to_json import FIELDS
from extract_gifu_2022_2025 import PATTERN
from format_gifu_2018_2021 import format_table

TITLE = '水稲主要品種作付面積の推移'
YEAR = re.compile(r'(?P<raw>(?:(?:平\s*成|令\s*和)\s*(?:元|[0-9０-９]+)|[0-9０-９]{4})\s*年\s*(?:産|度)?)')


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_pages(directory):
    directory = Path(directory)
    provenance = json.loads((directory / 'provenance.json').read_text(encoding='utf-8'))
    pages = provenance.get('pdf_pages', [provenance.get('pdf_page')])
    if not isinstance(pages, list) or not pages or any(type(p) is not int or p < 1 for p in pages) or len(set(pages)) != len(pages):
        raise ValueError('抽出記録のページが不正です')
    single = 'pdf_page' in provenance and 'pdf_pages' not in provenance
    return [(p, directory / ('page.txt' if single else f'page-{p}.txt')) for p in pages]


def parse_years(text):
    matches = list(YEAR.finditer(text))
    years = []
    for match in matches:
        raw = match.group('raw')
        compact = re.sub(r'\s+', '', unicodedata.normalize('NFKC', raw))
        era = re.match(r'(平成|令和)(元|[0-9]+)年(産|度)?$', compact)
        if era:
            n = 1 if era.group(2) == '元' else int(era.group(2))
            year = (1988 if era.group(1) == '平成' else 2018) + n
            if n < 1 or (era.group(1) == '平成' and n > 31):
                year = None
            meaning = era.group(3) or '未確認'
        else:
            west = re.fullmatch(r'([0-9]{4})年(産|度)?', compact)
            year, meaning = (int(west.group(1)), west.group(2) or '未確認') if west else (None, '未確認')
        years.append({'raw': raw, 'year': year, 'kind': meaning})
    return years


def list_candidates(directory):
    output = []
    for page, path in read_pages(directory):
        lines = path.read_text(encoding='utf-8').splitlines()
        starts = [i for i, line in enumerate(lines) if TITLE in unicodedata.normalize('NFKC', line)]
        for index, start in enumerate(starts):
            end = starts[index + 1] if index + 1 < len(starts) else len(lines)
            block = lines[start:end]
            header = block[1] if len(block) > 1 else ''
            years = parse_years(header)
            year_values = [item['year'] for item in years]
            warnings = []
            if len(years) != 4 or None in year_values or len(set(year_values)) != len(year_values) or any(y['kind'] != '産' for y in years):
                warnings.append('年産見出しを4年分一意に判別できません')
            residue = YEAR.sub('', header)
            if re.search(r'年|明\s*治|大\s*正|昭\s*和|令\s*和|平\s*成', residue):
                warnings.append('未解釈の年表記があります')
            if not any('岐阜県農産園芸課調べ' in line for line in block):
                warnings.append('対象表の注記が見つかりません')
            supported = page == 11 and year_values in ([2018, 2019, 2020, 2021], [2022, 2023, 2024, 2025]) and not warnings
            output.append({'id': f'p{page}-t{index + 1}', 'pdf_page': page, 'title': lines[start].strip(),
                           'year_heading_raw': header, 'years': years, 'warnings': warnings,
                           'format_supported': supported, 'start': start, 'end': end, 'path': str(path), 'page_sha256': file_hash(path)})
        if not starts:
            output.append({'pdf_page': page, 'status': '対象候補なし', 'path': str(path)})
    return output


def format_candidate(directory, candidate_id, output):
    candidates = [c for c in list_candidates(directory) if c.get('id') == candidate_id]
    if len(candidates) != 1 or not candidates[0]['format_supported']:
        raise ValueError('指定候補が存在しないか、この資料専用の整形に対応していません')
    candidate = candidates[0]
    lines = Path(candidate['path']).read_text(encoding='utf-8').splitlines()
    block = lines[candidate['start']:candidate['end']]
    while block and not block[-1].strip():
        block.pop()
    years = [y['year'] for y in candidate['years']]
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'出力先が既に存在します: {output}')
    # 全ての検証後に出力先を作る。入力や既存出力を変更しない。
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        if years[0] == 2018:
            text = temp / 'selected.txt'
            text.write_text('\n'.join(block) + '\n', encoding='utf-8')
            format_table(text, temp / 'formatted')
            with (temp / 'formatted' / 'raw.csv').open(encoding='utf-8', newline='') as stream:
                rows = list(csv.DictReader(stream))
        else:
            text = '\n'.join(block)
            if text.count('令和 ４ 年 産') != 1:
                raise ValueError('対象の年産見出しを特定できません')
            lower = text.split('令和 ４ 年 産', 1)[1]
            parsed = [row for line in lower.splitlines() if (row := PATTERN.findall(line))]
            if len(parsed) != 19 or any(len(row) != 4 for row in parsed):
                raise ValueError('下段の行数または列数が想定と異なります')
            for index, expected in ((11, 'その他'), (12, '計'), (16, 'その他'), (17, '計'), (18, '計')):
                if any(item[0] != expected for item in parsed[index]):
                    raise ValueError('下段の集計項目が想定と異なります')
            rows = []
            for index, row in enumerate(parsed):
                group = 'うるち' if index <= 12 else 'もち' if index <= 17 else '全体'
                kind = 'other' if index in (11, 16) else 'subtotal' if index in (12, 17) else 'total' if index == 18 else 'item'
                for col, (raw_name, area, share) in enumerate(row):
                    name = '小計' if kind == 'subtotal' else '合計' if kind == 'total' else raw_name.removeprefix('○')
                    rows.append(dict(year=2022 + col, group=group, name=name, kind=kind, recommended='yes' if raw_name.startswith('○') else 'no', area=area, share=share, page=11, position=f'下段表{index + 1}行・{col + 1}年目'))
        output.mkdir(parents=True, exist_ok=False)
        with (output / 'raw.csv').open('x', encoding='utf-8', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=FIELDS)
            writer.writeheader(); writer.writerows(rows)
        provenance = json.loads((Path(directory) / 'provenance.json').read_text(encoding='utf-8'))
        info = {'candidate': candidate, 'extraction_source': str(directory), 'source_provenance': provenance,
                'status': '未照合', 'notes': '選択表を原本と全セル・単位・注記まで照合する。'}
        (output / 'review.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    listing = sub.add_parser('list'); listing.add_argument('input')
    formatting = sub.add_parser('format'); formatting.add_argument('input'); formatting.add_argument('--candidate', required=True); formatting.add_argument('--output', required=True)
    args = parser.parse_args()
    try:
        if args.command == 'list':
            print(json.dumps(list_candidates(args.input), ensure_ascii=False, indent=2))
        else:
            print(f'{format_candidate(args.input, args.candidate, args.output)}行を整形しました。原本と照合してください。')
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as error:
        parser.exit(1, f'処理失敗: {error}\n')


if __name__ == '__main__':
    main()
