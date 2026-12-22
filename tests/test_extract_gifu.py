import csv
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
from extract_gifu_2022_2025 import extract

class ExtractTest(unittest.TestCase):
    def test_extract_and_reject_bad_table_or_existing_output(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            pdf = root / 'source.pdf'
            pdf.write_bytes(b'fictional test source')
            names = ['○品種'] * 11 + ['その他', '小 計'] + ['○もち'] * 3 + ['その他', '小 計', '合 計']
            lines = ['  '.join(f'{name} 100 20.0' for _ in range(4)) for name in names]
            page = '令和 ４ 年 産\n' + '\n'.join(lines) + '\n岐阜県農産園芸課調べ'
            class Result: stdout = page
            out = root / 'result'
            with patch('extract_gifu_2022_2025.subprocess.run', return_value=Result()):
                self.assertEqual(extract(pdf, out), 76)
                with (out / 'raw.csv').open(encoding='utf-8') as stream:
                    rows = list(csv.DictReader(stream))
                self.assertEqual(rows[0]['recommended'], 'yes')
                self.assertEqual(rows[44]['kind'], 'other')
                self.assertEqual(rows[-1]['kind'], 'total')
                with self.assertRaises(FileExistsError): extract(pdf, out)
            class BadResult: stdout = '令和 ４ 年 産\n岐阜県農産園芸課調べ'
            with patch('extract_gifu_2022_2025.subprocess.run', return_value=BadResult()):
                with self.assertRaises(ValueError): extract(pdf, root / 'bad')
                self.assertFalse((root / 'bad').exists())
            self.assertEqual(pdf.read_bytes(), b'fictional test source')

if __name__ == '__main__': unittest.main()
