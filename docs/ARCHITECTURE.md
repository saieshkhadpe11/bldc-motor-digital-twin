# System Architecture

This document describes the four-layer Hardware-in-the-Loop (HIL) architecture and mathematical models powering the **BLDC Motor Digital Twin**.

---

## 1. Four-Layer Overview

```text
+-----------------------------------------------------------------------+
| Layer 4: Browser Dashboard (index.html, css/style.css, js/*.js)       |
|  - Three.js WebGL 3D motor with kinematic rotor sync & camera presets |
|  - 5 smooth Canvas arc gauges (RPM, Temp, Vib RMS, Encoder, Health)   |
|  - 4 Chart.js 200-sample scrolling telemetry charts                   |
|  - Hall A/B/C LEDs, 3-axis accelerometer bars & session diagnostics   |
+-----------------------------------------------------------------------+
                                   ▲  ws://localhost:8765 (JSON @ 20 Hz)
                                   │  http://localhost:8080 (Static Assets)
+-----------------------------------------------------------------------+
| Layer 3: Python Asyncio Bridge (backend/server.py)                    |
|  - SerialReader daemon thread (115200 baud ASCII frame parser)        |
|  - MotorSimulator daemon thread (hardware-free 20 Hz physics)         |
|  - Thread-safe latest_data shared dictionary (threading.Lock)         |
|  - Async WebSocket broadcast loop & built-in HTTP server              |
+-----------------------------------------------------------------------+
                                   ▲  USB-Serial / CH340 (115200 baud 8N1)
+-----------------------------------------------------------------------+
| Layer 2: Embedded Processing (Fusion V1.0 EVM)                        |
|  - ATmega328PB MCU: 10-bit ADC (50 Hz loop), INT0 RPM counter,        |
|    Hall GPIO capture, J02 parallel bus output                         |
|  - Xilinx Spartan-3A (XC3S50A) FPGA: parallel sensor ingest,          |
|    filtering, RMS computation & UART framing                          |
+-----------------------------------------------------------------------+
                                   ▲  Analog (A0-A3) & Digital (D2, D5-D7)
+-----------------------------------------------------------------------+
| Layer 1: Physical Hardware & Sensors                                  |
|  - NEMA17 24V BLDC Motor (4000 RPM rated)                             |
|  - LM35D Temp | ADXL335 3-Axis Accel | Optical Encoder | Hall A/B/C   |
+-----------------------------------------------------------------------+
```

---

## 2. Embedded Processing & MCU-to-FPGA Transfer

The firmware in `arduino/fusion_sensor_reader.ino` samples sensors every `20 ms` (`50 Hz`), computes RPM over a `200 ms` window, and transmits data every `50 ms` (`20 Hz`):

- **Temperature (`LM35D` on `A0`):** 10-sample moving average with scale `(500.0 / 1024.0)` °C per ADC count (`10 mV/°C` at `5 V` reference).
- **3-Axis Accelerometer (`ADXL335` on `A1–A3`):** 5-sample moving average per axis centered at `ACCEL_ZERO_G = 512` (`VCC/2`), scaled by `(5.0 / 1024.0 / 0.3)` g/count (`300 mV/g`). Gravity (`1.0 g`) is subtracted from `Z` when computing RMS vibration:
  $$\mathrm{RMS} = \sqrt{V_x^2 + V_y^2 + (V_z - 1.0)^2}$$
- **Optical Encoder (`D2 / INT0`):** Rising-edge interrupt increments `encoderPulseCount`. Speed is calculated as:
  $$\mathrm{RPM} = \frac{N_{\text{pulses}} \times 60000}{\mathrm{PPR} \times \Delta t_{\text{ms}}}, \quad \mathrm{PPR} = 20$$
- **Hall Sensors (`D5–D7`):** Packed into a 3-bit integer `HLS = (HA << 2) | (HB << 1) | HC`.
- **J02 Parallel Bus (`sendDataToFPGA()`):** Uses 6 data lines (`D8–D13`, `PB0–PB5`) plus strobe (`FP_CLK`, `D3`) and ready (`FP_RDY`, `D4`) to send `0xAA` header, sensor IDs `0x01–0x06`, 16-bit big-endian payloads, and `0x55` footer.

---

## 3. Physics & Telemetry Models

### 3.1 Browser RK4 Physics Engine (`js/motor-physics.js`)
When switched to **SIMULATION** mode, `DCMotorPhysics` integrates the coupled electromechanical equations using 4th-order Runge-Kutta (`RK4`) with `maxDt = 1 ms`:

$$V = I_a R_a + L_a \frac{dI_a}{dt} + K_e \omega$$
$$J \frac{d\omega}{dt} = K_t I_a - T_L \operatorname{sgn}(\omega) - B \omega$$

Derived quantities computed every step include back-EMF ($K_e \omega$), electromagnetic torque ($K_t I_a$), copper losses ($I_a^2 R_a$), friction losses ($B \omega^2$), mechanical output power, and efficiency ($\eta$).

### 3.2 Server-Side Simulator (`backend/server.py` — `MotorSimulator`)
Used when running `--simulate` or when no CH340 USB-Serial board is detected:
- **RPM:** First-order step response toward `3200 RPM` when powered (`dt = 0.05 s`, gain `0.05`, ~1 s time constant).
- **Temperature:** Approaches $T_{\text{target}} = 25.0 + 50.0 \cdot (\mathrm{RPM} / 4000)$ with smoothing factor `0.02` per `50 ms` step.
- **Vibration:** Zeroed strictly when `RPM < 5` (`vx=0, vy=0, vz=1.0, rms=0.0`); above `5 RPM`, sinusoidal excitation and Gaussian noise both scale with `RPM / 4000`.

### 3.3 Composite Motor Health Index (`js/app.js`)
The dashboard calculates a real-time health score $H \in [0, 100]$:

$$H = \operatorname{clamp}\Big(100 - \max(0, T - 50)\cdot 0.5 - \max(0, \mathrm{RMS} - 0.5)\cdot 20,\; 0,\; 100\Big)$$
