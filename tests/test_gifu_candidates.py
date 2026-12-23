import csv
import json
import sys
import subprocess
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
from gifu_table_candidates import list_candidates, format_candidate, parse_years
from merge_reviewed_csv import merge
from csv_to_json import FIELDS

TITLE = '水稲主要品種作付面積の推移'
NOTE = '岐阜県農産園芸課調べ'


class CandidatesTest(unittest.TestCase):
    def test_years_preserve_original_and_distinguish_era_and_kind(self):
        years = parse_years('平 成 ３０ 年 産 令 和 元 年 産 ２０２０年度 2021年産')
        self.assertEqual([y['year'] for y in years], [2018, 2019, 2020, 2021])
        self.assertEqual(years[0]['raw'], '平 成 ３０ 年 産')
        self.assertEqual(years[2]['kind'], '度')
        self.assertIsNone(parse_years('平成３２年産')[0]['year'])

    def test_only_input_pages_list_candidates_and_reject_unsupported(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'provenance.json').write_text(json.dumps({'pdf_pages': [2, 7]}))
            (root / 'page-2.txt').write_text(f'{TITLE}\n平成３０年産 令和元年産 令和２年産 令和３年産\n{NOTE}\n{TITLE}\n昭和６３年産 令和２年産 令和２年産 令和３年産\n{NOTE}\n')
            (root / 'page-7.txt').write_text('対象外の表 2018年\n')
            (root / 'page-9.txt').write_text(f'{TITLE}\n2018年産 2019年産 2020年産 2021年産\n{NOTE}\n')
            items = list_candidates(root)
            self.assertEqual([item.get('id') for item in items], ['p2-t1', 'p2-t2', None])
            self.assertEqual([y['year'] for y in items[0]['years']], [2018, 2019, 2020, 2021])
            self.assertFalse(items[0]['format_supported'])
            self.assertTrue(items[1]['warnings'])
            self.assertEqual(items[2]['status'], '対象候補なし')
            with self.assertRaises(ValueError):
                format_candidate(root, 'p2-t1', root / 'output')
            self.assertFalse((root / 'output').exists())

    def test_selected_supported_lower_table_checks_structure_and_existing_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'provenance.json').write_text(json.dumps({'pdf_page': 11}))
            names = ['○品種'] * 11 + ['その他', '小 計'] + ['○もち'] * 3 + ['その他', '小 計', '合 計']
            rows = ['  '.join(f'{name} 100 20.0' for _ in range(4)) for name in names]
            text = TITLE + '\n令和 ４ 年 産  令和 ５ 年 産  令和 ６ 年 産  令和 ７ 年 産\n' + '\n'.join(rows) + '\n' + NOTE + '\n'
            path = root / 'page.txt'; path.write_text(text)
            self.assertTrue(list_candidates(root)[0]['format_supported'])
            self.assertEqual(format_candidate(root, 'p11-t1', root / 'out'), 76)
            self.assertEqual(json.loads((root / 'out' / 'review.json').read_text())['status'], '未照合')
            with self.assertRaises(FileExistsError): format_candidate(root, 'p11-t1', root / 'out')
            path.write_text(text.replace(rows[0], '構造が変わった'))
            with self.assertRaises(ValueError): format_candidate(root, 'p11-t1', root / 'bad')
            self.assertFalse((root / 'bad').exists())

    def test_merge_cli_requires_explicit_compatibility_confirmation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            result = subprocess.run([sys.executable, str(Path(__file__).resolve().parent.parent / 'tools' / 'merge_reviewed_csv.py'), '--reviewed', str(root / 'input.csv'), '--output', str(root / 'out')], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('--confirm-compatible', result.stderr)
            self.assertFalse((root / 'out').exists())

    def test_reviewed_merge_refuses_overlap_and_preserves_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def write(path, year, value):
                row = dict(year=str(year), group='米', name='A', kind='item', recommended='yes', area=value, share='0', page='11', position='row1')
                with path.open('w', encoding='utf-8', newline='') as f:
                    w = csv.DictWriter(f, fieldnames=FIELDS); w.writeheader(); w.writerow(row)
            a, b = root / 'a.csv', root / 'b.csv'
            write(a, 2018, ''); write(b, 2019, '0')
            original = a.read_bytes(), b.read_bytes()
            self.assertEqual(merge([a, b], root / 'out'), 2)
            with (root / 'out' / 'reviewed.csv').open(encoding='utf-8', newline='') as f:
                rows = list(csv.DictReader(f))
            self.assertEqual([r['area'] for r in rows], ['', '0'])
            self.assertEqual((a.read_bytes(), b.read_bytes()), original)
            with self.assertRaises(ValueError): merge([a, a], root / 'duplicate')
            write(b, 2018, '5')
            with self.assertRaises(ValueError): merge([a, b], root / 'overlap')
            self.assertFalse((root / 'overlap').exists())
            with self.assertRaises(FileExistsError): merge([a], root / 'out')


if __name__ == '__main__':
    unittest.main()
