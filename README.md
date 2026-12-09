# BLDC Motor Digital Twin

An industry-grade, real-time **Hardware-in-the-Loop (HIL) Digital Twin** for a **NEMA17 Brushless DC (BLDC) motor** using the **Fusion V1.0 EVM** (ATmega328PB MCU + Xilinx Spartan-3A FPGA), a Python `asyncio` TCP/WebSocket bridge, and an interactive browser-based 3D dashboard built with Three.js and Chart.js.

## Live Project Screenshots

### LIVE Mode (Server-Driven Digital Twin & Isometric 3D View)
![BLDC Motor Digital Twin — LIVE Mode](docs/images/dashboard-live.png)

### Telemetry Charts, Accelerometer Bars & Motor Diagnostics
![Telemetry Charts and Motor Diagnostics](docs/images/telemetry-diagnostics.png)

### SIMULATION Mode (Browser-Side RK4 Physics & Ramp-Up Curves)
![BLDC Motor Digital Twin — SIMULATION Mode](docs/images/dashboard-simulation.png)

### 3D Viewport — Front Camera Preset
![3D BLDC Motor — Front View](docs/images/motor-front-view.png)

---

## System Architecture

```text
Physical BLDC Motor + Sensors (LM35D, ADXL335, Optical Encoder, Hall A/B/C)
   │
   ▼  Analog / Interrupt / Digital I/O
ATmega328PB MCU (10 kSPS ADC, INT0 RPM Counter, Parallel Bus Output)
   │
   ▼  16-bit Parallel Bus (J02)
Xilinx XC3S50A Spartan-3A FPGA (16-tap MAF, RMS Calculation, UART Framing)
   │
   ▼  UART / USB Serial (115200 baud, CH340)
Python Backend (backend/server.py — SerialReader + MotorSimulator + HTTP :8080 + WebSocket :8765)
   │
   ▼  TCP / WebSocket JSON @ 20 Hz
Browser Dashboard (Three.js 3D Model + Canvas Arc Gauges + Chart.js + Health Diagnostics)
```

---

## Key Features

- **Dual Operation Modes:**
  - **LIVE Mode:** Streams real hardware sensor frames via USB Serial (`115200` baud) or falls back to the Python server-side `MotorSimulator` when no Fusion board is attached.
  - **SIMULATION Mode:** Runs a browser-side RK4 BLDC physics engine (`js/motor-physics.js`) with interactive Voltage (`0–48 V`), Power (`ON/OFF`), Direction (`CW/CCW`), Load Torque (`0–2 Nm`), and Friction sliders.
- **Interactive 3D BLDC Motor (`js/motor-3d.js`):** Real-time WebGL/Three.js rendering with orbit controls, preset camera views (`F`, `S`, `T`, `I`), rotor kinematic synchronization, Hall sensor indicators, and status badge (`IDLE`, `ACCELERATING`, `RUNNING`, `WARNING`, `FAULT`).
- **Real-Time Telemetry & Gauges (`js/gauges.js`, `js/charts.js`):**
  - 5 smooth-animated Canvas arc gauges (Speed RPM, Temperature °C, Vibration g RMS, Encoder Pulses, Health Score)
  - 4 streaming Chart.js graphs (Speed, Temperature, 3-Axis Vibration X/Y/Z, Vibration RMS)
  - Live 3-axis accelerometer bars and session diagnostics (Peak RPM, Max Temp, Max Vibration, Total Revolutions, Runtime, Anomalies)

---

## Project Structure

```text
dc-motor-twin/
├── index.html                      # Main dashboard UI
├── css/
│   └── style.css                   # Industrial dark-theme layout & styles
├── js/
│   ├── app.js                      # WebSocket client, mode control & diagnostics
│   ├── motor-3d.js                 # Three.js 3D BLDC motor model & camera presets
│   ├── gauges.js                   # HTML5 Canvas arc gauge renderer
│   ├── charts.js                   # Chart.js real-time streaming charts
│   └── motor-physics.js            # Browser-side RK4 physics simulation
├── backend/
│   ├── server.py                   # SerialReader, MotorSimulator, HTTP & WebSocket server
│   └── requirements.txt            # websockets, pyserial
├── arduino/
│   └── fusion_sensor_reader.ino    # ATmega328PB MCU firmware for Fusion V1.0 EVM
└── docs/
    └── images/                     # Real screenshots from the running application
```

---

## Quick Start

### 1. Install Python Dependencies
```bash
cd backend
pip install -r requirements.txt
```

### 2. Run in Simulation Mode (No Hardware Required)
```bash
python backend/server.py --simulate
```

### 3. Run with Fusion V1.0 EVM Hardware
```bash
# Auto-detect CH340 USB-Serial COM port
python backend/server.py

# Or specify a COM port explicitly
python backend/server.py --port COM3
```

### 4. Open Dashboard
Navigate to:
```text
http://localhost:8080
```

---

## Sensor & Pin Mapping (Fusion V1.0 EVM)

| Sensor | Model | Measurement | MCU Pin |
| :--- | :--- | :--- | :--- |
| Temperature | LM35D | Motor casing temperature (°C) | `A0` |
| Accelerometer X/Y/Z | ADXL335 | 3-axis vibration (±3 g) | `A1`, `A2`, `A3` |
| Optical Encoder | IR Slot | Rotor speed & pulse count | `D2 (INT0)` |
| Hall Effect A/B/C | Hall Sensors | 6-step commutation state | `D5`, `D6`, `D7` |
