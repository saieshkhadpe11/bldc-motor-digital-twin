# Communication Protocol Specification

This document defines the UART serial frame format emitted by the Fusion V1.0 EVM and the WebSocket JSON API exposed by `backend/server.py`.

---

## 1. UART Serial Protocol (`115200 baud`, `8N1`)

Frames are ASCII strings delimited by `$` characters and terminated with `\n`.

### System Banner
Sent once on MCU startup:
```text
$SYS:FUSION_BLDC_TWIN_V1.0$
```

### Telemetry Frame
Sent every `50 ms` (`20 Hz`):
```text
$RPM:1500.0,TMP:45.2,VX:0.120,VY:-0.030,VZ:1.010,RMS:0.124,ENC:12500,HLS:5,STS:1$
```

| Key | Type | Unit | Description |
| :--- | :--- | :--- | :--- |
| `RPM` | `float` | RPM | Measured motor rotational speed |
| `TMP` | `float` | °C | Filtered LM35D temperature |
| `VX` | `float` | g | ADXL335 X-axis acceleration |
| `VY` | `float` | g | ADXL335 Y-axis acceleration |
| `VZ` | `float` | g | ADXL335 Z-axis acceleration (`~1.0 g` at rest) |
| `RMS` | `float` | g | Gravity-compensated RMS vibration magnitude |
| `ENC` | `int` | pulses | Cumulative optical encoder pulse count |
| `HLS` | `int` | 0–7 | 3-bit Hall sensor state `(A << 2) \| (B << 1) \| C` |
| `STS` | `int` | 0–3 | Motor status code (see below) |

### Status Codes (`STS`)

| Code | State | Trigger Condition (MCU Firmware) |
| :--- | :--- | :--- |
| `0` | Stopped / Idle | `RPM <= 10` |
| `1` | Running | `RPM > 10` and within safe limits |
| `2` | Warning | `TMP > 70 °C` or `RMS > 2.5 g` (or `TMP > 60 °C` in `MotorSimulator`) |
| `3` | Fault | `TMP > 90 °C` or `RMS > 4.0 g` |

---

## 2. WebSocket JSON API (`ws://localhost:8765`)

### Server → Client (`init` and `sensor_data`)
Sent immediately on connection (`type: "init"`) and broadcast every `50 ms` (`type: "sensor_data"`):

```json
{
  "type": "sensor_data",
  "data": {
    "rpm": 3200.0,
    "temperature": 65.0,
    "vib_x": 0.159,
    "vib_y": -0.167,
    "vib_z": 1.221,
    "vib_rms": 0.319,
    "encoder_count": 62415,
    "hall_state": 4,
    "status": 2,
    "timestamp": 1765277500.12,
    "source": "simulation",
    "connected": true,
    "fpga_processed": false
  }
}
```

### Client → Server (`command`)
Commands sent from the browser to the backend:

```json
{ "type": "command", "command": "power_on" }
{ "type": "command", "command": "power_off" }
{ "type": "command", "command": "ping" }
```

When `"ping"` is received, the server replies with:
```json
{ "type": "pong" }
```
