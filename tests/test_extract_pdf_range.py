import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from extract_pdf_range import extract


class ExtractRangeTest(unittest.TestCase):
    def test_selected_page_and_lines_preserve_blanks_and_refuse_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'source.pdf'
            source.write_bytes(b'original')
            output = root / 'result'
            with patch('extract_pdf_range.subprocess.run', return_value=CompletedProcess([], 0, 'header\n  A   1\n\nend\n', '')) as run:
                extract(source, root / 'page', 11)
                self.assertEqual((root / 'page' / 'page.txt').read_text(), 'header\n  A   1\n\nend\n')
                self.assertIsNone(json.loads((root / 'page' / 'provenance.json').read_text())['text_lines_inclusive'])
                self.assertFalse((root / 'page' / 'selected.txt').exists())
                with self.assertRaises(ValueError):
                    extract(source, root / 'partial', 11, 2, None)
                extract(source, output, 11, 2, 3)
                self.assertEqual(run.call_args.args[0][1:5], ['-f', '11', '-l', '11'])
                self.assertEqual((output / 'selected.txt').read_text(), '  A   1\n\n')
                self.assertEqual(json.loads((output / 'provenance.json').read_text())['text_lines_inclusive'], [2, 3])
                with self.assertRaises(FileExistsError):
                    extract(source, output, 11, 2, 3)
                with self.assertRaises(ValueError):
                    extract(source, root / 'bad', 11, 1, 5)
            self.assertEqual(source.read_bytes(), b'original')
            self.assertFalse((root / 'bad').exists())


if __name__ == '__main__':
    unittest.main()
