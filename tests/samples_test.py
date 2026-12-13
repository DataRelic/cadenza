"""Protect the sample cache without accessing the network or the user's files."""

from hashlib import sha1
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import orchestra_sources as orchestra
from tools import piano_sources as sources
from tools import sample_cache as cache
from tools import vsco_sources as vsco


class SampleStore(unittest.TestCase):
    def setUp(self):
        cache = TemporaryDirectory()
        self.addCleanup(cache.cleanup)
        self.sample = sources.Sample(Path(cache.name) / "D#2v4.flac", -9, 21)
        self.data = b"example blob"
        self.checksum = sha1(
            f"blob {len(self.data)}\0".encode() + self.data
        ).hexdigest()

    def fetch(self):
        return sources._ensure_sample(self.sample, self.checksum, "fixture")

    def test_bad_cache_and_mismatched_download_are_both_replaced(self):
        self.sample.path.write_bytes(b"partial")
        with (
            patch.object(cache, "sleep"),
            patch.object(
                cache, "urlopen", side_effect=[BytesIO(b"bad"), BytesIO(self.data)]
            ) as fetch,
        ):
            self.assertEqual(self.fetch(), self.sample)
            self.assertEqual(fetch.call_count, 2)
            self.assertTrue(
                fetch.call_args.args[0].endswith("/fixture/Samples/D%232v4.flac")
            )
        self.assertEqual(self.sample.path.read_bytes(), self.data)
        self.assertEqual(list(self.sample.path.parent.iterdir()), [self.sample.path])
        with patch.object(
            cache, "urlopen", side_effect=AssertionError("unexpected network")
        ):
            self.assertEqual(self.fetch(), self.sample)

    def test_exhausted_retries_leave_no_partial_file(self):
        with (
            patch.object(cache, "sleep"),
            patch.object(cache, "urlopen", side_effect=lambda *a, **k: BytesIO(b"bad")),
        ):
            with self.assertRaisesRegex(RuntimeError, "checksum mismatch"):
                self.fetch()
        self.assertFalse(list(self.sample.path.parent.iterdir()))

    def test_invalid_requests_fail_before_download(self):
        self.assertEqual(sources.fetch_samples(set()), {})
        for key in [(22, 4), (36, 0), (108, 17)]:
            with self.assertRaisesRegex(ValueError, "Unsupported Salamander sample"):
                sources.fetch_samples({key})

    def test_ensemble_index_maps_layers_and_alternates_without_collisions(self):
        samples = vsco.library()
        self.assertEqual(len(samples), 475)
        self.assertEqual(
            {key.instrument for key in samples},
            {"Violin", "Viola", "Cello", "Solo Violin", "Flute", "Oboe"},
        )
        for key, (path, blob) in samples.items():
            self.assertEqual(vsco.mapping(path), key)
            self.assertRegex(blob, r"^[a-f0-9]{40}$")
            if key.instrument in ("Oboe", "Flute"):
                self.assertIn(key.articulation, {"sustain", "vibrato", "short"})
                continue
            for layer in (1, 2):
                for take in (1,) if key.long else (1, 2):
                    self.assertIn(
                        vsco.Key(
                            key.instrument, key.articulation, key.root, layer, take
                        ),
                        samples,
                    )
        self.assertEqual(
            vsco.mapping("Strings/Cello Section/susVib/Cello_C3_v3_1.wav"),
            vsco.Key("Cello", "vibrato", 60, 2, 1),
        )
        self.assertIsNone(vsco.mapping("Strings/Violin Solo/spic/Vln_G3_v1_RR1.wav"))
        with self.assertRaisesRegex(ValueError, "Unexpected VSCO tree"):
            vsco.index({"sha": vsco.REVISION, "truncated": True})

    def test_solo_octaves_and_wind_takes_match_the_recordings(self):
        samples = vsco.library()
        for key, filename in [
            (vsco.Key("Solo Violin", "vibrato", 69, 1, 1), "LLVln_ArcoVib_A4_p.wav"),
            (vsco.Key("Solo Violin", "short", 69, 2, 2), "LLVln_spic_A3_v2_rr2.wav"),
            (vsco.Key("Oboe", "sustain", 70, 3, 1), "Oboe_Sus_A#3_v3_Main.wav"),
            (vsco.Key("Oboe", "short", 74, 1, 2), "Oboe_Stacc_D4_v1_rr2_Main.wav"),
            (vsco.Key("Flute", "vibrato", 72, 1, 2), "LDFlute_susvib_C4_v1_2.wav"),
            (vsco.Key("Flute", "sustain", 81, 1, 1), "LDFlute_susNV_A4_v1_1.wav"),
        ]:
            self.assertEqual(Path(samples[key][0]).name, filename)

    def test_full_orchestra_patches_preserve_octaves_and_percussion_layers(self):
        samples = orchestra.library()
        self.assertEqual(len(samples), 1301)
        self.assertTrue(vsco.library().items() <= samples.items())
        for key, filename in [
            (vsco.Key("Double bass", "pluck", 28, 1, 1), "BKCtbss_Pizz_E0_v1_rr1.wav"),
            (vsco.Key("Horn", "mute", 46, 1, 1), "MOHorn_mute_A#1_v1_1.wav"),
            (vsco.Key("Trombone", "short", 58, 4, 2), "tenortbn_stac_A#2_v4_r2.wav"),
            (vsco.Key("Piccolo", "short", 82, 1, 1), "piccolo_A#4_staccato1.wav"),
            (vsco.Key("Bassoon", "short", 34, 2, 1), "PSBassoon_A#0_v2_rr1.wav"),
            (vsco.Key("Cymbals", "hit", 49, 1, 1), "cymbal-crash1_pp_rr1.wav"),
            (vsco.Key("Bass drum", "hit", 36, 1, 1), "BDrumNewhit_v1_rr1_Sum.wav"),
            (vsco.Key("Timpani", "roll", 42, 3, 1), "Timpani1_Roll_v3_rr1_Sum.wav"),
            (vsco.Key("Timpani", "hit", 47, 3, 1), "Timpani2_Hit_v3_rr1_Sum.wav"),
        ]:
            self.assertEqual(Path(samples[key][0]).name, filename)
        with self.assertRaisesRegex(ValueError, "Unexpected VSCO tree"):
            orchestra.index({"sha": vsco.REVISION, "truncated": True})

    def test_only_requested_string_samples_are_cached(self):
        path = "Strings/Viola Section/spic/Spic_F#3_v1_RR2.wav"
        key = vsco.Key("Viola", "short", 66, 1, 2)
        self.assertEqual(vsco.mapping(path), key)
        base = self.sample.path.parent
        with (
            patch.object(vsco, "cache_dir", return_value=base),
            patch.object(cache, "urlopen", return_value=BytesIO(self.data)) as fetch,
        ):
            for _ in range(2):
                files = vsco.fetch({key}, {key: (path, self.checksum)})
                self.assertEqual(files, {key: base / path})
                self.assertEqual(files[key].read_bytes(), self.data)
            fetch.assert_called_once()
            self.assertIn(vsco.REVISION, fetch.call_args.args[0])
            self.assertTrue(
                fetch.call_args.args[0].endswith(
                    "Viola%20Section/spic/Spic_F%233_v1_RR2.wav"
                )
            )


if __name__ == "__main__":
    unittest.main()
