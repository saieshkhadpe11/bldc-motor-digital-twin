# Hardware Setup Guide (Fusion V1.0 EVM)

This guide covers wiring, pin mapping, firmware flashing, and running the system in Hardware-in-the-Loop (HIL) mode.

---

## 1. Bill of Materials

| Component | Specification | Purpose |
| :--- | :--- | :--- |
| Evaluation Board | iMOStek Fusion V1.0 EVM | ATmega328PB MCU + Xilinx XC3S50A Spartan-3A FPGA + CH340 USB-Serial |
| Motor | NEMA17 BLDC Motor (24 V, 4000 RPM rated) | Physical rotating plant |
| Temperature Sensor | LM35D (`10 mV/°C`) | Motor housing thermal monitoring |
| Accelerometer | ADXL335 (`±3 g`, `300 mV/g`) | 3-axis mechanical vibration sensing |
| Speed Sensor | Light-blocking optical encoder (`PPR = 20`) | Shaft speed & cumulative revolution counting |
| Commutation Sensors | Integrated Hall A / B / C | Rotor magnetic sector tracking |

---

## 2. Pin Mapping

### Sensor Inputs (ATmega328PB)

| Signal | Sensor | MCU Pin | Mode |
| :--- | :--- | :--- | :--- |
| Temperature | LM35D `VOUT` | `A0` | Analog Input (`5 V` ref) |
| Vibration X | ADXL335 `X` | `A1` | Analog Input |
| Vibration Y | ADXL335 `Y` | `A2` | Analog Input |
| Vibration Z | ADXL335 `Z` | `A3` | Analog Input |
| Encoder Pulse | Optical Out | `D2 (INT0)` | Digital Input (`INPUT_PULLUP`, rising edge) |
| Hall A | BLDC Hall A | `D5` | Digital Input (`INPUT_PULLUP`) |
| Hall B | BLDC Hall B | `D6` | Digital Input (`INPUT_PULLUP`) |
| Hall C | BLDC Hall C | `D7` | Digital Input (`INPUT_PULLUP`) |

### MCU → FPGA Parallel Interface (`J02` Header)

| Firmware Macro | Arduino Pin | AVR Port | Fusion Pin | Role |
| :--- | :--- | :--- | :--- | :--- |
| `FP_D0` – `FP_D5` | `D8` – `D13` | `PB0` – `PB5` | `FP_UC_15` – `FP_UC_10` | 6-bit parallel data bus |
| `FP_CLK` | `D3` | `PD3` | `FP_UC_02` | Clock / strobe pulse |
| `FP_RDY` | `D4` | `PD4` | `FP_UC_03` | Frame ready signal |

---

## 3. Flashing & Running

1. Open `arduino/fusion_sensor_reader.ino` in the Arduino IDE.
2. Select the ATmega328 / Fusion V1.0 board target and the detected CH340 COM port, then upload the sketch.
3. Verify the COM port from the project root:
   ```bash
   python backend/server.py --list-ports
   ```
4. Launch the bridge server (auto-detects CH340 or specify `--port`):
   ```bash
   python backend/server.py
   # or
   python backend/server.py --port COM3 --baud 115200
   ```
5. Open `http://localhost:8080` in your browser and ensure **LIVE** mode is selected.
