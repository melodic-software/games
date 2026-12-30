#!/usr/bin/env python3

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "vibevoice_transcribe", HERE / "vibevoice_transcribe.py"
)
assert SPEC is not None and SPEC.loader is not None
vibevoice_transcribe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(vibevoice_transcribe)

RATE = 10


class _FakeTensor:
    def __init__(self, shape: tuple[int, int]) -> None:
        self.shape = shape

    def __getitem__(self, key: object) -> _FakeTensor:
        if isinstance(key, tuple) and len(key) == 2 and isinstance(key[1], slice):
            start = key[1].start or 0
            return _FakeTensor((self.shape[0], max(0, self.shape[1] - start)))
        return self


class _FakeInputs(dict[str, object]):
    def to(self, _device: object, _dtype: object) -> _FakeInputs:
        return self


class SplitWindowsCase(unittest.TestCase):
    def test_short_audio_is_one_window(self) -> None:
        self.assertEqual(
            vibevoice_transcribe.split_windows([1.0] * 50, RATE, 10), [(0, 50)]
        )

    def test_split_lands_on_quietest_frame_without_dropping_audio(self) -> None:
        audio = [1.0] * 150
        audio[70:72] = [0.0, 0.0]
        self.assertEqual(
            vibevoice_transcribe.split_windows(audio, RATE, 10), [(0, 71), (71, 150)]
        )


class ToSegmentsCase(unittest.TestCase):
    def test_offsets_times_and_keeps_speakers_unique_across_windows(self) -> None:
        segments, next_speaker = vibevoice_transcribe.to_segments(
            [
                {"Start": 0.5, "End": 1, "Speaker": 0, "Content": " Hello. "},
                {"Start": 1, "End": 2, "Speaker": 1, "Content": "Hi."},
            ],
            60.0,
            2,
        )
        self.assertEqual(
            segments,
            [
                {"start": 60.5, "end": 61.0, "text": "Hello.", "speaker": 2},
                {"start": 61.0, "end": 62.0, "text": "Hi.", "speaker": 3},
            ],
        )
        self.assertEqual(next_speaker, 4)

    def test_drops_sound_events_and_blank_entries(self) -> None:
        segments, _ = vibevoice_transcribe.to_segments(
            [
                {"Start": 0, "End": 1, "Content": "[Music]"},
                {"Start": 1, "End": 2, "Content": "Spoken line."},
                {"Start": 2, "End": 3, "Speaker": 0, "Content": "   "},
            ],
            0.0,
            0,
        )
        self.assertEqual(segments, [{"start": 1.0, "end": 2.0, "text": "Spoken line."}])


class LoadRuntimeCase(unittest.TestCase):
    def test_missing_ffmpeg_marks_engine_unavailable(self) -> None:
        torch = mock.MagicMock()
        torch.cuda.is_available.return_value = True
        torch.cuda.get_device_properties.return_value.total_memory = (
            vibevoice_transcribe.MIN_GPU_BYTES
        )
        modules = {"torch": torch, "transformers": mock.MagicMock()}
        with (
            mock.patch.dict(sys.modules, modules),
            mock.patch.dict("os.environ"),
            mock.patch("shutil.which", return_value=None),
            self.assertRaisesRegex(
                vibevoice_transcribe.EngineUnavailableError, "ffmpeg"
            ),
        ):
            vibevoice_transcribe.load_runtime()

    def test_insufficient_gpu_memory_marks_engine_unavailable(self) -> None:
        torch = mock.MagicMock()
        torch.cuda.is_available.return_value = True
        torch.cuda.get_device_properties.return_value.total_memory = 8_000_000_000
        modules = {"torch": torch, "transformers": mock.MagicMock()}
        with (
            mock.patch.dict(sys.modules, modules),
            mock.patch.dict("os.environ"),
            self.assertRaisesRegex(
                vibevoice_transcribe.EngineUnavailableError, "24 GB"
            ),
        ):
            vibevoice_transcribe.load_runtime()


class TranscribeContractCase(unittest.TestCase):
    def test_preloaded_runtime_monkeypatch_contract_and_schema_alignment(self) -> None:
        torch = mock.MagicMock()
        torch.bfloat16 = "bf16"
        torch.inference_mode.return_value = contextlib.nullcontext()

        processor = mock.MagicMock()
        processor.feature_extractor.sampling_rate = RATE
        processor.apply_transcription_request.return_value = _FakeInputs(
            {"input_ids": _FakeTensor((1, 4))}
        )
        processor.decode.return_value = [
            [{"Start": 0.5, "End": 2.0, "Speaker": 0, "Content": "Vulkan pipeline"}]
        ]

        model = mock.MagicMock()
        model.device = "cuda:0"
        model.dtype = "bf16"
        model.generate.return_value = _FakeTensor((1, 10))

        loaded_proc = type(
            "LoadedProc",
            (),
            {"from_pretrained": staticmethod(lambda *_a, **_k: processor)},
        )
        loaded_model = type(
            "LoadedModel",
            (),
            {"from_pretrained": staticmethod(lambda *_a, **_k: model)},
        )
        fake_runtime = vibevoice_transcribe.Runtime(
            torch, loaded_proc, loaded_model, "5.3.0"
        )

        with (
            mock.patch.object(
                vibevoice_transcribe, "load_runtime", return_value=fake_runtime
            ),
            mock.patch.object(
                vibevoice_transcribe, "decode_audio", return_value=[0.1] * 20
            ),
        ):
            transcript = vibevoice_transcribe.transcribe(
                "clip.wav",
                "Vulkan",
                vibevoice_transcribe.MODEL_SINGLE_PASS_LIMIT_SECONDS,
            )

        self.assertEqual(transcript["model"], vibevoice_transcribe.MODEL)
        self.assertIsNone(transcript["language"])
        self.assertEqual(
            transcript["segments"],
            [{"start": 0.5, "end": 2.0, "text": "Vulkan pipeline", "speaker": 0}],
        )

        envelope_example = json.loads(
            (HERE / "../schemas/examples/envelope.example.json").read_text(
                encoding="utf-8"
            )
        )
        example_transcript = envelope_example["transcript"]
        self.assertEqual(set(transcript.keys()), set(example_transcript.keys()))
        self.assertEqual(
            set(transcript["segments"][0].keys()),
            set(example_transcript["segments"][0].keys()),
        )


class MainCase(unittest.TestCase):
    def run_main(self, *argv: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with (
            mock.patch.object(sys, "argv", ["vibevoice_transcribe.py", *argv]),
            contextlib.redirect_stdout(out),
            contextlib.redirect_stderr(err),
        ):
            code = vibevoice_transcribe.main()
        return code, out.getvalue(), err.getvalue()

    def test_unavailable_host_exits_with_code_3(self) -> None:
        with mock.patch.object(
            vibevoice_transcribe,
            "load_runtime",
            side_effect=vibevoice_transcribe.EngineUnavailableError("no GPU here"),
        ):
            for argv in (["--probe"], ["--media", "clip.webm"]):
                with self.subTest(argv=argv):
                    code, out, err = self.run_main(*argv)
                    self.assertEqual(code, vibevoice_transcribe.EXIT_UNAVAILABLE)
                    self.assertEqual(out, "")
                    self.assertIn("no GPU here", err)

    def test_media_invocation_emits_single_json_object(self) -> None:
        result: dict[str, object] = {"model": "m", "language": None, "segments": []}
        with mock.patch.object(
            vibevoice_transcribe, "transcribe", return_value=result
        ) as mocked:
            code, out, _ = self.run_main("--media", "clip.webm", "--terms=a, b")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out), result)
        self.assertEqual(mocked.call_args.args[:2], ("clip.webm", "a, b"))


if __name__ == "__main__":
    unittest.main()
