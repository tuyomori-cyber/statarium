#!/usr/bin/env python3
"""Extract an explicitly selected page, optionally narrowing its text lines for review."""
import argparse
import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone, timedelta
from pathlib import Path


def parse_pages(value):
    pages = []
    for part in value.split(','):
        if not re.fullmatch(r'[0-9]+(?:-[0-9]+)?', part):
            raise ValueError('ページ指定は 1,3-5 の形式で入力してください')
        bounds = [int(number) for number in part.split('-')]
        first, last = bounds[0], bounds[-1]
        if first < 1 or last < first:
            raise ValueError('ページ番号は1以上、範囲は昇順にしてください')
        pages.extend(range(first, last + 1))
    if len(set(pages)) != len(pages):
        raise ValueError('ページが重複しています')
    return pages


def extract_pages(source, output, pages):
    source = Path(source)
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'出力先が既に存在します: {output}')
    contents = {}
    for page in pages:
        result = subprocess.run(['pdftotext', '-f', str(page), '-l', str(page), '-layout', str(source), '-'],
                                check=True, capture_output=True, text=True)
        contents[page] = result.stdout
    info = {'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
            'pdf_pages': pages, 'extracted_at': datetime.now(timezone(timedelta(hours=9))).isoformat(timespec='seconds'),
            'tool': 'pdftotext -layout', 'status': '未照合・未数値化',
            'source_url': '未確認', 'retrieved_at': '未確認', 'license': '未確認'}
    output.mkdir(parents=True, exist_ok=False)
    for page, content in contents.items():
        (output / f'page-{page}.txt').write_text(content, encoding='utf-8')
    (output / 'provenance.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def extract(source, output, page, start=None, end=None):
    if page < 1 or (start is None) != (end is None) or (start is not None and (start < 1 or end < start)):
        raise ValueError('ページと行範囲は1以上で、終了行は開始行以上にしてください')
    source = Path(source)
    result = subprocess.run(['pdftotext', '-f', str(page), '-l', str(page), '-layout', str(source), '-'],
                            check=True, capture_output=True, text=True)
    lines = result.stdout.splitlines()
    if end is not None and end > len(lines):
        raise ValueError(f'指定ページの行数は{len(lines)}です。範囲を確認してください')
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    (output / 'page.txt').write_text(result.stdout, encoding='utf-8')
    if start is not None:
        (output / 'selected.txt').write_text('\n'.join(lines[start - 1:end]) + '\n', encoding='utf-8')
    info = {'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
            'pdf_page': page, 'text_lines_inclusive': [start, end] if start is not None else None,
            'extracted_at': datetime.now(timezone(timedelta(hours=9))).isoformat(timespec='seconds'),
            'tool': 'pdftotext -layout', 'status': '未照合・未数値化',
            'source_url': '未確認', 'retrieved_at': '未確認', 'license': '未確認'}
    (output / 'provenance.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf'); parser.add_argument('output')
    parser.add_argument('--page', required=True, help='PDF上のページ番号（例: 11、1-11、1,3-5）')
    parser.add_argument('--start-line', type=int, help='抽出テキストの開始行（1始まり、含む）')
    parser.add_argument('--end-line', type=int, help='抽出テキストの終了行（含む）')
    args = parser.parse_args()
    try:
        pages = parse_pages(args.page)
        if len(pages) == 1:
            extract(args.pdf, args.output, pages[0], args.start_line, args.end_line)
        else:
            if args.start_line is not None or args.end_line is not None:
                raise ValueError('行範囲は単一ページの場合のみ指定できます')
            extract_pages(args.pdf, args.output, pages)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'抽出失敗: {error}\n')
    print(f'未照合のページを抽出しました: {args.output}。原本と照合してください。')
