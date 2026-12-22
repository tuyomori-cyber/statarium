#!/usr/bin/env python3
"""Extract an explicitly selected page, optionally narrowing its text lines for review."""
import argparse
import hashlib
import json
import subprocess
from datetime import datetime, timezone, timedelta
from pathlib import Path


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
    parser.add_argument('--page', type=int, required=True, help='PDF上のページ番号（1始まり）')
    parser.add_argument('--start-line', type=int, help='抽出テキストの開始行（1始まり、含む）')
    parser.add_argument('--end-line', type=int, help='抽出テキストの終了行（含む）')
    args = parser.parse_args()
    try:
        extract(args.pdf, args.output, args.page, args.start_line, args.end_line)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'抽出失敗: {error}\n')
    print(f'未照合のページを抽出しました: {args.output}。原本と照合してください。')
