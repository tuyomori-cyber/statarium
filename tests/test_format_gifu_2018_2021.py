import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from format_gifu_2018_2021 import format_table


def sample():
    lines = [''] * 27
    lines[1] = '平 成 ３０ 年 産 令和 ３ 年 産'
    lines[26] = '岐阜県農産園芸課調べ'
    def row(cells, boundaries):
        return ''.join(cell.ljust(boundaries[i + 1] - boundaries[i]) if i < 3 else cell for i, cell in enumerate(cells))
    for i in range(5, 16):
        cells = ['○品種A 1 1.0', '○品種B 2 2.0', '○品種C 3 3.0', '○品種D 4 4.0']
        if i >= 13:
            cells[0] = ''
        lines[i - 1] = row(cells, [0, 36, 61, 87])
    for i in range(18, 26):
        if i in (19, 24, 25):
            cells = ['小 計 10 1.0'] * 4 if i != 25 else ['合 計 10 100.0'] * 4
            if i == 24:
                cells[0] = '小 計 0.0'
        else:
            cells = ['その他 1 1.0'] * 4
        lines[i - 1] = row(cells, [0, 32, 66, 92])
    return '\n'.join(lines) + '\n'


class FormatTest(unittest.TestCase):
    def test_preserves_missing_cells_and_rejects_unexpected_input(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / 'source.txt'
            source.write_text(sample(), encoding='utf-8')
            self.assertEqual(format_table(source, root / 'out'), 73)
            with (root / 'out' / 'raw.csv').open(encoding='utf-8', newline='') as stream:
                rows = list(csv.DictReader(stream))
            blank = next(r for r in rows if r['year'] == '2018' and r['group'] == 'もち' and r['kind'] == 'subtotal')
            self.assertEqual((blank['area'], blank['share']), ('', '0.0'))
            self.assertEqual(sum(r['year'] == '2018' for r in rows), 16)
            with self.assertRaises(FileExistsError):
                format_table(source, root / 'out')
            source.write_text(sample().replace('岐阜県農産園芸課調べ', '別の表'), encoding='utf-8')
            with self.assertRaises(ValueError):
                format_table(source, root / 'invalid')
            self.assertFalse((root / 'invalid').exists())


if __name__ == '__main__':
    unittest.main()
