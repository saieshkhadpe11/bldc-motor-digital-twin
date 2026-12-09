"""Unit tests for the BLDC Motor Digital Twin backend server."""

import os
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
import server  # noqa: E402


class TestSerialFrameParser(unittest.TestCase):
    """Tests for SerialReader._parse_frame."""

    def setUp(self):
        self.reader = server.SerialReader("COM_TEST")

    def test_valid_frame_updates_latest_data(self):
        frame = "RPM:1500.0,TMP:45.2,VX:0.120,VY:-0.030,VZ:1.010,RMS:0.124,ENC:12500,HLS:5,STS:1"
        self.reader._parse_frame(frame)

        with server.data_lock:
            self.assertEqual(server.latest_data["rpm"], 1500.0)
            self.assertEqual(server.latest_data["temperature"], 45.2)
            self.assertAlmostEqual(server.latest_data["vib_x"], 0.12)
            self.assertAlmostEqual(server.latest_data["vib_y"], -0.03)
            self.assertAlmostEqual(server.latest_data["vib_z"], 1.01)
            self.assertAlmostEqual(server.latest_data["vib_rms"], 0.124)
            self.assertEqual(server.latest_data["encoder_count"], 12500)
            self.assertEqual(server.latest_data["hall_state"], 5)
            self.assertEqual(server.latest_data["status"], 1)
            self.assertEqual(server.latest_data["source"], "serial")
            self.assertTrue(server.latest_data["connected"])
            self.assertTrue(server.latest_data["fpga_processed"])

    def test_malformed_frame_is_ignored_safely(self):
        self.reader._parse_frame("RPM:999.0")
        self.reader._parse_frame("RPM:not_a_number,TMP:bad")

        with server.data_lock:
            self.assertEqual(server.latest_data["rpm"], 999.0)


class TestMotorSimulator(unittest.TestCase):
    """Tests for MotorSimulator physics and telemetry output."""

    def test_zero_vibration_when_motor_stopped(self):
        sim = server.MotorSimulator()
        sim.set_power(False)
        sim.start()
        try:
            time.sleep(0.15)
            with server.data_lock:
                self.assertEqual(server.latest_data["rpm"], 0)
                self.assertEqual(server.latest_data["vib_x"], 0.0)
                self.assertEqual(server.latest_data["vib_y"], 0.0)
                self.assertEqual(server.latest_data["vib_z"], 1.0)
                self.assertEqual(server.latest_data["vib_rms"], 0.0)
                self.assertEqual(server.latest_data["hall_state"], 0)
                self.assertEqual(server.latest_data["status"], 0)
        finally:
            sim.stop()

    def test_motor_ramps_up_and_heats_when_powered(self):
        sim = server.MotorSimulator()
        sim.set_power(True)
        sim.start()
        try:
            time.sleep(0.35)
            with server.data_lock:
                self.assertGreater(server.latest_data["rpm"], 100.0)
                self.assertGreater(server.latest_data["temperature"], 25.0)
                self.assertGreater(server.latest_data["encoder_count"], 0)
                self.assertIn(server.latest_data["hall_state"], range(1, 7))
                self.assertEqual(server.latest_data["source"], "simulation")
        finally:
            sim.stop()


if __name__ == "__main__":
    unittest.main()
