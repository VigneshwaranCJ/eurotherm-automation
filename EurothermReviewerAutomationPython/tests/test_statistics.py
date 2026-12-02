"""Range statistics from raw samples: Reviewer's method, edge cases, comparison and file output."""
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.dom.minidom import parseString

from reviewer.config import WORKSPACE
from reviewer.reports.statistics import (build_rows, compare, parse_points, rounded, summarise, utc_ms,
                                         write_csv, write_excel)

START = utc_ms("2026-11-16T18:28:00Z")  # 23:58 IST
MINUTE = 60000


def points(*samples, aggregated=False):
    """samples: (minutes after START, value or None) -> Reviewer's 'ms,mode,value,aggregated,display'."""
    flag = "True" if aggregated else "False"
    return [f"{START + round(m * MINUTE)},0,{'' if v is None else repr(v)},{flag},{'No Data' if v is None else f'{v:.1f}'}"
            for m, v in samples]


def day(values, step=2):
    return points(*((i * step, v) for i, v in enumerate(values)))


class MethodTests(unittest.TestCase):
    def test_both_range_ends_are_included_and_the_mean_is_arithmetic(self):
        result = summarise(parse_points(day([1.0, 2.0, 4.0, 8.0])), START, START + 6 * MINUTE)
        self.assertEqual({k: result[k] for k in ("first", "last", "min", "max", "mean", "samples")},
                         dict(first=1.0, last=8.0, min=1.0, max=8.0, mean=3.75, samples=4))
        inner = summarise(parse_points(day([1.0, 2.0, 4.0, 8.0])), START + 1, START + 6 * MINUTE - 1)
        self.assertEqual((inner["first"], inner["last"], inner["samples"]), (2.0, 4.0, 2))

    def test_a_gap_does_not_weight_the_mean_by_time(self):
        # Reviewer's Avg matched the plain mean, not a time-weighted one, across a 64-minute gap.
        result = summarise(parse_points(points((0, 10.0), (2, 10.0), (66, 40.0))), START, START + 66 * MINUTE)
        self.assertEqual(result["mean"], 20.0)
        self.assertEqual(result["gaps"], [(START + 2 * MINUTE, START + 66 * MINUTE)])

    def test_no_data_markers_are_left_out_and_listed(self):
        result = summarise(parse_points(points((0, 1.0), (0.0000167, None), (2, 3.0))), START, START + 2 * MINUTE)
        self.assertEqual((result["samples"], result["mean"], len(result["noDataMarkers"])), (2, 2.0, 1))

    def test_duplicate_times_count_once_or_withhold_the_statistics(self):
        same = summarise(parse_points(points((0, 1.0), (2, 3.0), (2, 3.0))), START, START + 2 * MINUTE)
        self.assertEqual((same["status"], same["mean"], same["samples"], len(same["duplicateTimestamps"])), ("OK", 2.0, 2, 1))
        different = summarise(parse_points(points((0, 1.0), (2, 3.0), (2, 5.0))), START, START + 2 * MINUTE)
        self.assertTrue(different["status"].startswith("Withheld"))
        self.assertNotIn("mean", different)

    def test_an_empty_range_and_aggregated_samples(self):
        self.assertEqual(summarise(parse_points(day([1.0])), START + MINUTE, START + 2 * MINUTE)["status"], "No data")
        self.assertEqual(summarise([], START, START + MINUTE)["status"], "No data")
        with self.assertRaisesRegex(ValueError, "aggregated"):
            summarise(parse_points(points((0, 1.0), aggregated=True)), START, START + MINUTE)
        with self.assertRaisesRegex(ValueError, "finite"):
            parse_points([f"{START},0,nan,False,nan"])

    def test_min_and_max_report_their_first_time(self):
        result = summarise(parse_points(day([5.0, 1.0, 9.0, 1.0, 9.0])), START, START + 8 * MINUTE)
        self.assertEqual((result["minTime"], result["maxTime"]), (START + 2 * MINUTE, START + 4 * MINUTE))

    def test_rounding_is_half_away_from_zero_at_the_display_decimals(self):
        self.assertEqual([rounded(v, 1) for v in (22.95, -22.95, 22.94, 0.05)], [23.0, -23.0, 22.9, 0.1])
        self.assertEqual(summarise(parse_points([f"{START},0,1.234,False,1.23"]), START, START)["decimals"], 2)


class ComparisonTests(unittest.TestCase):
    ours = summarise(parse_points(day([1.0, 2.0, 3.0])), START, START + 4 * MINUTE)
    reviewer = dict(first=1.0, last=3.0, min=1.0, max=3.0, mean=2.0, containsInvalidDataForStatistics=False)

    def test_agreement_needs_full_precision_and_the_printed_values(self):
        printed = dict(start=1.0, end=3.0, min=1.0, max=3.0, mean=2.0)
        self.assertEqual(compare(self.ours, self.reviewer, printed), [])
        self.assertEqual(compare(self.ours, dict(self.reviewer, mean=2.0 + 1e-12)), [])
        self.assertIn("mean: calculated 2.0, Reviewer 2.001", compare(self.ours, dict(self.reviewer, mean=2.001))[0])
        self.assertIn("printed 2.1", compare(self.ours, self.reviewer, dict(printed, mean=2.1))[0])
        self.assertIn("invalid", compare(self.ours, dict(self.reviewer, containsInvalidDataForStatistics=True))[0])
        self.assertIn("no statistics", compare(self.ours, None)[0])


class OutputTests(unittest.TestCase):
    def rows(self):
        sample = dict(channels=[dict(channelName="AR HUM", units="%RH", dataPoints=day([49.3, 57.6, 50.0])),
                                dict(channelName="AR TEMP", units="°C", dataPoints=day([23.0, 21.7, 23.0])),
                                dict(channelName="=ULTF", units="°C", dataPoints=[])])
        official = {"AR HUM": dict(first=49.3, last=50.0, min=49.3, max=57.6, mean=52.4),
                    "AR TEMP": dict(first=23.0, last=23.0, min=21.7, max=23.0, mean=22.566666666666666)}
        group = dict(groupName="SLS733(EUT-01)", instrument=dict(instrumentName="SLS-GL-EUT-01"), timezoneOffset=19800000)
        interval = dict(start="2026-11-16T18:28:00Z", end="2026-11-16T18:32:00Z")
        units = [(1, "AR", ("AR HUM", "AR TEMP")), (2, "=ULTF", ("=ULTF",))]
        return build_rows(units, sample, official, {}, interval, group, "2026-11-17")

    def test_rows_carry_instrument_channel_units_day_and_times(self):
        rows, mismatches = self.rows()
        self.assertEqual([(r["report"], r["channel"], r["units"], r["matches"]) for r in rows],
                         [("AR", "AR HUM", "%RH", False), ("AR", "AR TEMP", "°C", True), ("=ULTF", "=ULTF", "°C", False)])
        self.assertEqual((rows[1]["startTime"], rows[1]["endTime"], rows[1]["mean"], rows[1]["day"]),
                         ("16/11/2026 23:58:00", "17/11/2026 00:02:00", 22.6, "2026-11-17"))
        self.assertEqual([m["channel"] for m in mismatches], ["AR HUM", "=ULTF"])
        self.assertIn("No data", rows[2]["notes"])

    def test_excel_and_csv_are_readable_and_safe(self):
        rows, _ = self.rows()
        with tempfile.TemporaryDirectory(dir=WORKSPACE) as folder:
            excel, text = Path(folder) / "s.xlsx", Path(folder) / "s.csv"
            write_excel(excel, rows)
            write_csv(text, rows)
            with zipfile.ZipFile(excel) as book:
                for name in book.namelist():
                    parseString(book.read(name))
                sheet = book.read("xl/worksheets/sheet1.xml").decode()
            self.assertIn("AR TEMP", sheet)
            self.assertIn("<v>22.6</v>", sheet)
            csv_text = text.read_text(encoding="utf-8-sig")
            self.assertIn("'=ULTF", csv_text)  # Not run as a spreadsheet formula.
            self.assertEqual(list(Path(folder).glob("*.part")), [])


if __name__ == "__main__":
    unittest.main()
