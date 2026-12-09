"""
============================================================
BLDC Motor Digital Twin — TCP/WebSocket Bridge Server
============================================================

Reads sensor data from Fusion V1.0 EVM (via USB Serial / COM port)
and serves it to the browser-based 3D Digital Twin via WebSocket (TCP).

Data Flow:
    Fusion Board (FPGA UART) → USB Serial (COM port) → This Server → WebSocket → Browser

Features:
    - Auto-detects available COM ports
    - Parses the sensor data frame format
    - Serves WebSocket on port 8765
    - Also serves HTTP on port 8080 (for the frontend)
    - Supports simulation mode when no hardware is connected
    - Thread-safe data sharing between serial reader and WebSocket server

Usage:
    python server.py                     # Auto-detect COM port
    python server.py --port COM3         # Specify COM port
    python server.py --simulate          # Run with simulated sensor data
    python server.py --list-ports        # List available COM ports

Requirements:
    pip install websockets pyserial

Author: Digital Twin System
============================================================
"""

import asyncio
import json
import time
import math
import random
import argparse
import threading
import sys
import os
from http.server import HTTPServer, SimpleHTTPRequestHandler
from functools import partial

try:
    import serial
    import serial.tools.list_ports
    HAS_SERIAL = True
except ImportError:
    HAS_SERIAL = False
    print("[WARN] pyserial not installed. Install with: pip install pyserial")
    print("[WARN] Running in simulation mode only.\n")

try:
    import websockets
    from websockets.asyncio.server import serve as ws_serve
    HAS_WEBSOCKETS = True
except ImportError:
    try:
        import websockets
        HAS_WEBSOCKETS = True
    except ImportError:
        HAS_WEBSOCKETS = False
        print("[ERROR] websockets not installed. Install with: pip install websockets")
        sys.exit(1)


# ============================================================
# CONFIGURATION
# ============================================================

SERIAL_BAUD = 115200
WEBSOCKET_PORT = 8765
HTTP_PORT = 8080
FRONTEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ============================================================
# GLOBAL STATE
# ============================================================

latest_data = {
    "rpm": 0,
    "temperature": 25.0,
    "vib_x": 0.0,
    "vib_y": 0.0,
    "vib_z": 0.0,
    "vib_rms": 0.0,
    "encoder_count": 0,
    "hall_state": 0,
    "status": 0,
    "timestamp": 0,
    "source": "none",  # "serial", "simulation", "none"
    "connected": False,
    "fpga_processed": False,
}

data_lock = threading.Lock()
connected_clients = set()


# ============================================================
# SERIAL READER
# ============================================================

class SerialReader:
    """Reads and parses sensor data from the Fusion V1.0 board via USB Serial."""
    
    def __init__(self, port, baud=SERIAL_BAUD):
        self.port = port
        self.baud = baud
        self.ser = None
        self.running = False
        self.thread = None
    
    def connect(self):
        """Open serial connection."""
        try:
            self.ser = serial.Serial(
                port=self.port,
                baudrate=self.baud,
                timeout=1,
                bytesize=serial.EIGHTBITS,
                parity=serial.PARITY_NONE,
                stopbits=serial.STOPBITS_ONE,
            )
            print(f"[SERIAL] Connected to {self.port} at {self.baud} baud")
            return True
        except serial.SerialException as e:
            print(f"[SERIAL] Failed to connect: {e}")
            return False
    
    def start(self):
        """Start reading serial data in a background thread."""
        self.running = True
        self.thread = threading.Thread(target=self._read_loop, daemon=True)
        self.thread.start()
    
    def stop(self):
        """Stop the serial reader."""
        self.running = False
        if self.ser and self.ser.is_open:
            self.ser.close()
        if self.thread:
            self.thread.join(timeout=2)
    
    def _read_loop(self):
        """Main serial read loop."""
        buffer = ""
        while self.running:
            try:
                if self.ser and self.ser.in_waiting:
                    chunk = self.ser.read(self.ser.in_waiting).decode('ascii', errors='ignore')
                    buffer += chunk
                    
                    # Process complete frames
                    while '$' in buffer:
                        # Find frame: $...data...$
                        start = buffer.find('$')
                        end = buffer.find('$', start + 1)
                        
                        if end == -1:
                            # Incomplete frame, wait for more data
                            buffer = buffer[start:]
                            break
                        
                        frame = buffer[start + 1:end]
                        buffer = buffer[end + 1:]
                        
                        # Skip system messages
                        if frame.startswith("SYS:"):
                            print(f"[SERIAL] System: {frame}")
                            continue
                        
                        # Parse data frame
                        self._parse_frame(frame)
                else:
                    time.sleep(0.005)  # 5ms sleep to prevent CPU spin
                    
            except serial.SerialException as e:
                print(f"[SERIAL] Error: {e}")
                time.sleep(1)
            except Exception as e:
                print(f"[SERIAL] Unexpected error: {e}")
                time.sleep(0.1)
    
    def _parse_frame(self, frame):
        """
        Parse a data frame like:
        RPM:1500,TMP:45.2,VX:0.12,VY:-0.03,VZ:1.01,RMS:1.02,ENC:12500,HLS:5,STS:1
        """
        global latest_data
        
        try:
            fields = {}
            for pair in frame.split(','):
                if ':' in pair:
                    key, value = pair.split(':', 1)
                    fields[key.strip()] = value.strip()
            
            with data_lock:
                if 'RPM' in fields:
                    latest_data['rpm'] = float(fields['RPM'])
                if 'TMP' in fields:
                    latest_data['temperature'] = float(fields['TMP'])
                if 'VX' in fields:
                    latest_data['vib_x'] = float(fields['VX'])
                if 'VY' in fields:
                    latest_data['vib_y'] = float(fields['VY'])
                if 'VZ' in fields:
                    latest_data['vib_z'] = float(fields['VZ'])
                if 'RMS' in fields:
                    latest_data['vib_rms'] = float(fields['RMS'])
                if 'ENC' in fields:
                    latest_data['encoder_count'] = int(fields['ENC'])
                if 'HLS' in fields:
                    latest_data['hall_state'] = int(fields['HLS'])
                if 'STS' in fields:
                    latest_data['status'] = int(fields['STS'])
                
                latest_data['timestamp'] = time.time()
                latest_data['source'] = 'serial'
                latest_data['connected'] = True
                latest_data['fpga_processed'] = True
                
        except (ValueError, KeyError) as e:
            pass  # Skip malformed frames silently


# ============================================================
# SIMULATOR (for testing without hardware)
# ============================================================

class MotorSimulator:
    """Simulates BLDC motor sensor data for testing without hardware."""
    
    def __init__(self):
        self.running = False
        self.thread = None
        self.time = 0
        self.rpm = 0
        self.target_rpm = 0
        self.temperature = 25.0
        self.powered = False
        self.encoder_count = 0
        self.hall_step = 0
    
    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._sim_loop, daemon=True)
        self.thread.start()
        print("[SIM] Motor simulator started")
    
    def stop(self):
        self.running = False
        if self.thread:
            self.thread.join(timeout=2)
    
    def set_power(self, on):
        self.powered = on
        self.target_rpm = 3200 if on else 0
    
    def _sim_loop(self):
        global latest_data
        dt = 0.05  # 50ms = 20Hz
        
        while self.running:
            self.time += dt
            
            # Simulate RPM (first-order response)
            rpm_diff = self.target_rpm - self.rpm
            self.rpm += rpm_diff * 0.05  # ~1s time constant
            if abs(self.rpm) < 0.5:
                self.rpm = 0
            
            # Simulate temperature (rises with RPM, cools when idle)
            target_temp = 25.0 + (self.rpm / 4000.0) * 50.0
            self.temperature += (target_temp - self.temperature) * 0.02
            
            # Simulate vibration (zero when motor off, proportional to RPM)
            base_vib = (self.rpm / 4000.0) * 0.3
            noise_scale = self.rpm / 4000.0  # noise scales with RPM
            if self.rpm < 5:
                vx, vy, vz = 0.0, 0.0, 1.0
                rms = 0.0
            else:
                vx = base_vib * math.sin(self.time * 120) + random.gauss(0, 0.02) * noise_scale
                vy = base_vib * math.cos(self.time * 120) + random.gauss(0, 0.02) * noise_scale
                vz = 1.0 + base_vib * math.sin(self.time * 60) + random.gauss(0, 0.01) * noise_scale
                rms = math.sqrt(vx**2 + vy**2 + (vz - 1.0)**2)
            
            # Simulate encoder
            self.encoder_count += int(self.rpm * 20 / 60 * dt)  # PPR=20
            
            # Simulate hall state (cycles through 1-6)
            if self.rpm > 10:
                steps_per_sec = self.rpm / 60.0 * 6  # 6 hall states per revolution
                self.hall_step = int(self.time * steps_per_sec) % 6 + 1
            else:
                self.hall_step = 0
            
            # Determine status
            status = 0
            if self.rpm > 10:
                status = 1
            if self.temperature > 60:
                status = 2
            
            with data_lock:
                latest_data.update({
                    "rpm": round(self.rpm, 1),
                    "temperature": round(self.temperature, 1),
                    "vib_x": round(vx, 3),
                    "vib_y": round(vy, 3),
                    "vib_z": round(vz, 3),
                    "vib_rms": round(rms, 3),
                    "encoder_count": self.encoder_count,
                    "hall_state": self.hall_step,
                    "status": status,
                    "timestamp": time.time(),
                    "source": "simulation",
                    "connected": True,
                    "fpga_processed": False,
                })
            
            time.sleep(dt)


# ============================================================
# WEBSOCKET SERVER
# ============================================================

async def ws_handler(websocket):
    """Handle a WebSocket client connection."""
    connected_clients.add(websocket)
    client_addr = websocket.remote_address
    print(f"[WS] Client connected: {client_addr}")
    
    try:
        # Send initial state
        with data_lock:
            await websocket.send(json.dumps({
                "type": "init",
                "data": latest_data.copy()
            }))
        
        # Handle incoming messages from browser
        async for message in websocket:
            try:
                msg = json.loads(message)
                
                if msg.get("type") == "command":
                    cmd = msg.get("command")
                    if cmd == "power_on":
                        if hasattr(ws_handler, 'simulator') and ws_handler.simulator:
                            ws_handler.simulator.set_power(True)
                    elif cmd == "power_off":
                        if hasattr(ws_handler, 'simulator') and ws_handler.simulator:
                            ws_handler.simulator.set_power(False)
                    elif cmd == "ping":
                        await websocket.send(json.dumps({"type": "pong"}))
                        
            except json.JSONDecodeError:
                pass
                
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        connected_clients.discard(websocket)
        print(f"[WS] Client disconnected: {client_addr}")


async def broadcast_loop():
    """Periodically broadcast sensor data to all connected WebSocket clients."""
    while True:
        if connected_clients:
            with data_lock:
                message = json.dumps({
                    "type": "sensor_data",
                    "data": latest_data.copy()
                })
            
            # Broadcast to all connected clients (iterate over a COPY to avoid RuntimeError)
            clients_snapshot = connected_clients.copy()
            disconnected = set()
            for client in clients_snapshot:
                try:
                    await client.send(message)
                except (websockets.exceptions.ConnectionClosed, Exception):
                    disconnected.add(client)
            
            connected_clients.difference_update(disconnected)
        
        await asyncio.sleep(0.05)  # 20Hz broadcast rate


async def start_websocket_server():
    """Start the WebSocket server."""
    print(f"[WS] WebSocket server starting on ws://localhost:{WEBSOCKET_PORT}")
    
    try:
        # Try newer API first
        async with ws_serve(ws_handler, "0.0.0.0", WEBSOCKET_PORT):
            await broadcast_loop()
    except (TypeError, AttributeError):
        # Fall back to older API
        server = await websockets.serve(ws_handler, "0.0.0.0", WEBSOCKET_PORT)
        print(f"[WS] WebSocket server running on ws://localhost:{WEBSOCKET_PORT}")
        await broadcast_loop()


# ============================================================
# HTTP SERVER (serves the frontend files)
# ============================================================

class QuietHTTPHandler(SimpleHTTPRequestHandler):
    """HTTP handler that serves frontend files with minimal logging."""
    
    def log_message(self, format, *args):
        pass  # Suppress HTTP logs
    
    def end_headers(self):
        # Add CORS headers
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


def start_http_server():
    """Start HTTP server for the frontend."""
    handler = partial(QuietHTTPHandler, directory=FRONTEND_DIR)
    httpd = HTTPServer(("0.0.0.0", 8080), handler)
    print(f"[HTTP] Frontend server at http://localhost:8080")
    httpd.serve_forever()


# ============================================================
# MAIN
# ============================================================

def list_com_ports():
    """List available COM ports."""
    if not HAS_SERIAL:
        print("pyserial not installed. Cannot list ports.")
        return
    
    ports = serial.tools.list_ports.comports()
    if not ports:
        print("No COM ports found.")
        return
    
    print("\nAvailable COM Ports:")
    print("-" * 60)
    for port in ports:
        print(f"  {port.device:10s}  {port.description}")
    print("-" * 60)


def main():
    parser = argparse.ArgumentParser(
        description="BLDC Motor Digital Twin — TCP/WebSocket Bridge Server"
    )
    parser.add_argument("--port", "-p", type=str, default=None,
                        help="COM port (e.g., COM3 or /dev/ttyUSB0)")
    parser.add_argument("--baud", "-b", type=int, default=SERIAL_BAUD,
                        help=f"Baud rate (default: {SERIAL_BAUD})")
    parser.add_argument("--simulate", "-s", action="store_true",
                        help="Run with simulated sensor data (no hardware needed)")
    parser.add_argument("--list-ports", "-l", action="store_true",
                        help="List available COM ports and exit")
    parser.add_argument("--ws-port", type=int, default=WEBSOCKET_PORT,
                        help=f"WebSocket port (default: {WEBSOCKET_PORT})")
    parser.add_argument("--http-port", type=int, default=HTTP_PORT,
                        help=f"HTTP port (default: {HTTP_PORT})")
    
    args = parser.parse_args()
    
    if args.list_ports:
        list_com_ports()
        return
    
    ws_port = args.ws_port
    http_port = args.http_port
    
    print("=" * 60)
    print("  BLDC Motor Digital Twin — Server")
    print("  TCP/WebSocket Bridge for Fusion V1.0 EVM")
    print("=" * 60)
    
    # Start data source (serial or simulator)
    reader = None
    simulator = None
    
    if args.simulate or not HAS_SERIAL:
        print("\n[MODE] Simulation mode (no hardware)")
        simulator = MotorSimulator()
        simulator.start()
        ws_handler.simulator = simulator
        
        # Auto-power on after 2 seconds for demo
        def auto_power():
            time.sleep(2)
            simulator.set_power(True)
            print("[SIM] Motor powered ON")
        threading.Thread(target=auto_power, daemon=True).start()
        
    elif args.port:
        print(f"\n[MODE] Serial mode → {args.port}")
        reader = SerialReader(args.port, args.baud)
        if reader.connect():
            reader.start()
        else:
            print("[WARN] Falling back to simulation mode")
            simulator = MotorSimulator()
            simulator.start()
            ws_handler.simulator = simulator
    else:
        # Auto-detect COM port
        print("\n[MODE] Auto-detecting COM port...")
        ports = serial.tools.list_ports.comports()
        fusion_port = None
        
        for port in ports:
            desc = port.description.lower()
            if 'ch340' in desc or 'ch341' in desc or 'usb-serial' in desc:
                fusion_port = port.device
                print(f"[SERIAL] Found likely Fusion board: {port.device} ({port.description})")
                break
        
        if fusion_port:
            reader = SerialReader(fusion_port, args.baud)
            if reader.connect():
                reader.start()
            else:
                print("[WARN] Falling back to simulation mode")
                simulator = MotorSimulator()
                simulator.start()
                ws_handler.simulator = simulator
        else:
            print("[WARN] No Fusion board detected. Use --port to specify or --simulate for demo")
            print("[WARN] Starting in simulation mode...")
            simulator = MotorSimulator()
            simulator.start()
            ws_handler.simulator = simulator
    
    # Start HTTP server in background thread
    http_thread = threading.Thread(target=start_http_server, daemon=True)
    http_thread.start()
    
    print(f"\n{'=' * 60}")
    print(f"  Frontend:   http://localhost:{http_port}")
    print(f"  WebSocket:  ws://localhost:{ws_port}")
    print(f"{'=' * 60}")
    print(f"\n  Open http://localhost:{http_port} in your browser!")
    print(f"  Press Ctrl+C to stop.\n")
    
    # Start WebSocket server (blocks)
    try:
        asyncio.run(start_websocket_server())
    except KeyboardInterrupt:
        print("\n[SERVER] Shutting down...")
        if reader:
            reader.stop()
        if simulator:
            simulator.stop()


if __name__ == "__main__":
    main()
