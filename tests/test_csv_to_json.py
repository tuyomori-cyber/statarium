import csv
import json
import tempfile
import unittest
from pathlib import Path
from tools.csv_to_json import convert, FIELDS

class ConvertTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.config = {'meta': {'id': 'x', 'title': '架空', 'timeGranularity': 'year', 'chartType': 'bar-race', 'chart': {'metric': 'area'}},
          'metrics': [{'id': 'area', 'name': '面積', 'unit': 'ha', 'column': 'area'}, {'id': 'share', 'name': '比率', 'unit': '%', 'column': 'share'}],
          'entities': [{'id': 'a', 'name': '品種A', 'group': 'うるち', 'source_name': '品種A', 'kind': 'item'}]}
        self.row = {'year': '2022', 'group': 'うるち', 'name': '品種A', 'kind': 'item', 'recommended': 'yes', 'area': '1,234', 'share': '0', 'page': '11', 'position': 'row1'}
        self.config_path = self.root / 'config.json'
        self.config_path.write_text(json.dumps(self.config), encoding='utf-8')
        self.csv_path = self.root / 'data.csv'

    def write_rows(self, rows):
        with self.csv_path.open('w', encoding='utf-8', newline='') as f:
            w = csv.DictWriter(f, fieldnames=FIELDS); w.writeheader(); w.writerows(rows)

    def test_convert_preserves_input_and_zero_and_refuses_overwrite(self):
        self.write_rows([self.row]); original = self.csv_path.read_bytes()
        out = self.root / 'out'; self.assertEqual(convert(self.csv_path, self.config_path, out), 2)
        result = json.loads((out / 'data.json').read_text())
        self.assertEqual([r['value'] for r in result['records']], [1234, 0])
        self.assertEqual(self.csv_path.read_bytes(), original)
        with self.assertRaises(FileExistsError): convert(self.csv_path, self.config_path, out)

    def test_invalid_rows_rejected_without_output(self):
        cases = [[{**self.row, 'area': ''}], [{**self.row, 'area': '秘匿'}], [{**self.row, 'area': '1,2,3'}], [{**self.row, 'name': '不明'}], [self.row, self.row], [{**self.row, 'kind': 'total'}]]
        for rows in cases:
            with self.subTest(rows=rows):
                self.write_rows(rows); out = self.root / 'out'
                with self.assertRaises(ValueError): convert(self.csv_path, self.config_path, out)
                self.assertFalse(out.exists())

if __name__ == '__main__': unittest.main()
