#!/usr/bin/env python3
"""Create a separate localhost-only preview of a candidate dataset."""
import argparse
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def prepare(candidate, output):
    candidate = Path(candidate)
    for name in ('meta.json', 'data.json'):
        if not (candidate / name).is_file():
            raise ValueError(f'{name} がありません')
    vendor = ROOT / 'node_modules/echarts/dist/echarts.min.js'
    if not vendor.is_file():
        raise ValueError('ECharts がありません。npm ci を実行してください')
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    shutil.copytree(ROOT / 'web', output / 'web')
    (output / 'datasets/example').mkdir(parents=True)
    for name in ('meta.json', 'data.json'):
        shutil.copyfile(candidate / name, output / 'datasets/example' / name)
    dest = output / 'node_modules/echarts/dist'
    dest.mkdir(parents=True)
    shutil.copyfile(vendor, dest / 'echarts.min.js')
    return output

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('candidate'); parser.add_argument('output')
    args = parser.parse_args()
    try:
        result = prepare(args.candidate, args.output)
    except (ValueError, OSError) as e:
        parser.exit(1, f'プレビュー準備失敗: {e}\n')
    print(f'未公開のプレビューを作成しました: {result}')
    print(f'python3 -m http.server 8000 --bind 127.0.0.1 --directory {result}')
    print('http://127.0.0.1:8000/web/ を開いてください。外部公開しないでください。')
