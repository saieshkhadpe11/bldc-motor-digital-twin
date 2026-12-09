<div align="center">

# BLDC Motor Digital Twin

**Real-Time Hardware-in-the-Loop (HIL) 3D Digital Twin for a NEMA17 Brushless DC Motor**  
*ATmega328PB MCU + Xilinx Spartan-3A FPGA (Fusion V1.0 EVM) → Python `asyncio` WebSocket Bridge → Three.js & Chart.js Browser Dashboard*

[![CI](https://github.com/saieshkhadpe11/bldc-motor-digital-twin/actions/workflows/ci.yml/badge.svg)](https://github.com/saieshkhadpe11/bldc-motor-digital-twin/actions/workflows/ci.yml)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Three.js](https://img.shields.io/badge/Three.js-r128-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Chart.js](https://img.shields.io/badge/Chart.js-4.4-FF6384?logo=chartdotjs&logoColor=white)](https://www.chartjs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-00e676.svg)](LICENSE)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Live Dashboard Showcase](#live-dashboard-showcase)
- [System Architecture](#system-architecture)
- [Key Features](#key-features)
- [Hardware & Sensor Pipeline](#hardware--sensor-pipeline)
- [Mathematical & Physics Models](#mathematical--physics-models)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [CLI Options](#cli-options)
- [Running Tests](#running-tests)
- [Documentation](#documentation)
- [License](#license)

---

## Overview

This repository implements an end-to-end **Digital Twin** for monitoring, simulating, and diagnosing a **24 V, 4000 RPM NEMA17 BLDC motor**. It connects physical telemetry from an **iMOStek Fusion V1.0 EVM** (dual ATmega328PB microcontroller and Xilinx XC3S50A Spartan-3A FPGA) to a real-time WebGL browser interface over a `20 Hz` TCP/WebSocket stream—with zero proprietary cloud or SCADA dependencies.

It supports two seamless operating modes:
1. **LIVE Mode (HIL / Server Sim):** Streams real UART frames (`115200 baud`) from the Fusion board, or falls back automatically to the Python server-side `MotorSimulator` when no hardware is connected.
2. **SIMULATION Mode (Browser RK4):** Runs an independent 4th-order Runge-Kutta electromechanical motor solver directly in the browser with real-time sliders for **Voltage (`0–48 V`)**, **Load Torque (`0–2 Nm`)**, **Viscous Friction**, **Direction (`CW / CCW`)**, and **Power (`ON / OFF`)**.

---

## Live Dashboard Showcase

<table>
  <tr>
    <td width="50%">
      <strong>LIVE Mode — Isometric 3D Twin & Telemetry</strong><br>
      <img src="docs/images/dashboard-live.png" alt="LIVE Mode Dashboard">
    </td>
    <td width="50%">
      <strong>SIMULATION Mode — RK4 Ramp-Up Curves</strong><br>
      <img src="docs/images/dashboard-simulation.png" alt="SIMULATION Mode Dashboard">
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Telemetry Charts, Accelerometer Bars & Diagnostics</strong><br>
      <img src="docs/images/telemetry-diagnostics.png" alt="Telemetry and Motor Diagnostics">
    </td>
    <td width="50%">
      <strong>3D Viewport — Front Camera Preset (<code>F</code>)</strong><br>
      <img src="docs/images/motor-front-view.png" alt="3D BLDC Motor Front View">
    </td>
  </tr>
</table>

---

## System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 1: Physical Motor & Sensors (NEMA17 24V BLDC)                     │
│   LM35D Temp (A0) · ADXL335 X/Y/Z (A1–A3) · Encoder (D2) · Hall (D5–D7) │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ Analog / Interrupt / Digital I/O
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 2: Fusion V1.0 EVM (ATmega328PB MCU + Xilinx XC3S50A FPGA)        │
│   50 Hz Sensor Sampling · 200 ms RPM Window · J02 6-bit Parallel Bus    │
│   FPGA Signal Conditioning & 115200 baud UART Frame ($RPM:...,STS:X$)   │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ USB Serial (CH340)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 3: Python Backend (backend/server.py)                             │
│   SerialReader Thread · MotorSimulator · HTTP (:8080) · WebSocket (:8765)│
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ JSON @ 20 Hz (TCP/WebSocket)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 4: Browser Dashboard (index.html + js/*.js)                       │
│   Three.js 3D Motor · 5 Arc Gauges · 4 Chart.js Graphs · Health Index   │
└─────────────────────────────────────────────────────────────────────────┘
```

For full protocol payloads and mathematical details, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/PROTOCOL.md`](docs/PROTOCOL.md).

---

## Key Features

- **3D Interactive BLDC Motor (`js/motor-3d.js`):** Physically-based WebGL model with stator housing, cooling fins, shaft, terminal block, top indicator LEDs, camera presets (`F`, `S`, `T`, `I`), orbit controls, and real-time angular velocity synchronization.
- **Smooth Canvas Arc Gauges (`js/gauges.js`):** Five low-pass interpolated arc gauges tracking **Speed (`RPM`)**, **Temperature (`°C`)**, **Vibration (`g RMS`)**, **Encoder (`pulses`)**, and **Health (`0–100`)**.
- **200-Point Streaming Charts (`js/charts.js`):** Real-time Chart.js plots for Speed, Temperature, 3-Axis Vibration (`X / Y / Z`), and Vibration RMS.
- **Fault & Health Diagnostics (`js/app.js`):**
  - Live **Hall A / B / C** sector LEDs and 3-axis accelerometer progress bars.
  - Status badge transitioning across `IDLE`, `ACCELERATING`, `RUNNING`, `WARNING`, and `FAULT`.
  - Session diagnostics tracking **Peak RPM**, **Max Temperature**, **Max Vibration**, **Total Revolutions**, **Runtime**, and **Anomaly Count**.
- **Auto-Discovery & Thread Safety (`backend/server.py`):** Automatic CH340 COM port scanning, `threading.Lock`-guarded state sharing, snapshot-safe WebSocket client broadcasting, and automatic browser reconnection.

---

## Hardware & Sensor Pipeline

| Sensor / Interface | Model / Port | Parameter | MCU Pin | Sampling / Rate |
| :--- | :--- | :--- | :--- | :--- |
| Temperature | **LM35D** (`10 mV/°C`) | Casing temperature (`0–100 °C`) | `A0` | `50 Hz`, 10-tap MAF |
| Accelerometer (X, Y, Z) | **ADXL335** (`±3 g`, `300 mV/g`) | 3-axis vibration (`g`) | `A1`, `A2`, `A3` | `50 Hz`, 5-tap MAF |
| Optical Encoder | **IR Light-Blocking** (`20 PPR`) | Shaft speed (`RPM`) & pulses | `D2 (INT0)` | Rising-edge ISR |
| Commutation Sensors | **Hall A / B / C** | 3-bit rotor sector (`0–7`) | `D5`, `D6`, `D7` | Digital `INPUT_PULLUP` |
| MCU → FPGA Link | **J02 Parallel Bus** | Packed 16-bit sensor frames | `D8–D13`, `D3`, `D4` | `20 Hz` strobe transfer |

Detailed wiring and flashing instructions are documented in [`docs/HARDWARE_SETUP.md`](docs/HARDWARE_SETUP.md).

---

## Mathematical & Physics Models

- **Browser RK4 Solver (`js/motor-physics.js`):**
  $$V = I_a R_a + L_a \frac{dI_a}{dt} + K_e \omega, \qquad J \frac{d\omega}{dt} = K_t I_a - T_L \operatorname{sgn}(\omega) - B \omega$$
- **Gravity-Compensated Vibration RMS:**
  $$\mathrm{RMS} = \sqrt{V_x^2 + V_y^2 + (V_z - 1.0)^2}$$
- **Composite Health Score:**
  $$H = \operatorname{clamp}\Big(100 - \max(0, T - 50)\cdot 0.5 - \max(0, \mathrm{RMS} - 0.5)\cdot 20,\; 0,\; 100\Big)$$

---

## Project Structure

```text
bldc-motor-digital-twin/
├── .github/workflows/
│   └── ci.yml                      # Automated unit tests on push & PR
├── arduino/
│   └── fusion_sensor_reader.ino    # ATmega328PB MCU firmware (ADC, INT0, J02, UART)
├── backend/
│   ├── requirements.txt            # Python dependencies (websockets, pyserial)
│   └── server.py                   # SerialReader, MotorSimulator, HTTP & WebSocket server
├── css/
│   └── style.css                   # Dark industrial telemetry dashboard theme
├── docs/
│   ├── ARCHITECTURE.md             # 4-layer architecture & physics equations
│   ├── HARDWARE_SETUP.md           # Fusion V1.0 EVM wiring, pinout & flashing guide
│   ├── PROTOCOL.md                 # UART $...$ frame & WebSocket JSON specs
│   └── images/                     # Real screenshots from the running dashboard
├── js/
│   ├── app.js                      # WebSocket client, mode toggling & diagnostics
│   ├── charts.js                   # Chart.js 200-sample streaming time-series plots
│   ├── gauges.js                   # HTML5 Canvas arc gauge renderer
│   ├── motor-3d.js                 # Three.js WebGL 3D BLDC motor & camera presets
│   └── motor-physics.js            # 4th-order Runge-Kutta (RK4) motor simulator
├── tests/
│   └── test_server.py              # Unit tests for frame parser & MotorSimulator
├── index.html                      # Single-page dashboard layout
├── requirements.txt                # Root convenience dependency file
├── LICENSE                         # MIT License
└── README.md                       # Project documentation
```

---

## Quick Start

### 1. Clone the Repository
```bash
git clone https://github.com/saieshkhadpe11/bldc-motor-digital-twin.git
cd bldc-motor-digital-twin
```

### 2. Install Python Dependencies
```bash
pip install -r requirements.txt
```

### 3. Launch the Digital Twin
- **Without hardware (Simulation Mode):**
  ```bash
  python backend/server.py --simulate
  ```
- **With Fusion V1.0 EVM connected (Auto-detect CH340 COM port):**
  ```bash
  python backend/server.py
  ```

### 4. Open the Dashboard
Open your browser and visit:
```text
http://localhost:8080
```

---

## CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--simulate`, `-s` | `False` | Run with built-in `MotorSimulator` (no hardware required) |
| `--port`, `-p` | Auto-detect | Specify serial port (e.g. `COM3` or `/dev/ttyUSB0`) |
| `--baud`, `-b` | `115200` | Serial baud rate |
| `--list-ports`, `-l` | — | List available COM ports and exit |
| `--ws-port` | `8765` | WebSocket server port |
| `--http-port` | `8080` | HTTP frontend server port |

---

## Running Tests

```bash
python -m unittest discover -s tests -v
```

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — System layers, J02 parallel bus, RK4 & thermal/vibration models
- [`docs/PROTOCOL.md`](docs/PROTOCOL.md) — UART `$...$` telemetry frame & WebSocket JSON API
- [`docs/HARDWARE_SETUP.md`](docs/HARDWARE_SETUP.md) — Fusion V1.0 EVM wiring, sensor pins & flashing steps

---

## License

Released under the [MIT License](LICENSE).
