import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from extract_pdf_range import extract, extract_pages, parse_pages


class ExtractRangeTest(unittest.TestCase):
    def test_page_specifications(self):
        self.assertEqual(parse_pages('1-4'), [1, 2, 3, 4])
        self.assertEqual(parse_pages('1,3,5'), [1, 3, 5])
        self.assertEqual(parse_pages('1,3-5'), [1, 3, 4, 5])
        for value in ('', '0', '4-2', '1,,2', '1,2-3,3', '-1', '1-'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_pages(value)

    def test_multiple_pages_are_selected_and_failures_leave_no_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'source.pdf'
            source.write_bytes(b'original')
            def run(command, **kwargs):
                page = int(command[2])
                if page == 9:
                    raise OSError('failed')
                return CompletedProcess(command, 0, f'page {page}\n', '')
            with patch('extract_pdf_range.subprocess.run', side_effect=run) as mock:
                extract_pages(source, root / 'out', [1, 3, 4])
                self.assertEqual([call.args[0][2] for call in mock.call_args_list], ['1', '3', '4'])
                self.assertEqual((root / 'out' / 'page-3.txt').read_text(), 'page 3\n')
                self.assertFalse((root / 'out' / 'page-2.txt').exists())
                self.assertEqual(json.loads((root / 'out' / 'provenance.json').read_text())['pdf_pages'], [1, 3, 4])
                with self.assertRaises(FileExistsError):
                    extract_pages(source, root / 'out', [1])
                with self.assertRaises(OSError):
                    extract_pages(source, root / 'failed', [1, 9])
                self.assertFalse((root / 'failed').exists())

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
