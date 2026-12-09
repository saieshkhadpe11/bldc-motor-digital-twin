/**
 * BLDC Motor Digital Twin — Main Application
 * Connects to Python TCP/WebSocket backend for live sensor data
 * Also supports local simulation mode
 */

(function () {
    'use strict';

    // ===== MODULES =====
    let view3d, gauges, charts;
    let lastTime = 0;
    let fpsFrames = 0;
    let fpsTime = 0;
    let chartUpdateCounter = 0;
    const CHART_UPDATE_INTERVAL = 3;

    // ===== STATE =====
    let appMode = 'live';         // 'live' or 'simulation'
    let wsConnection = null;
    let wsConnected = false;
    let wsReconnectTimer = null;
    const WS_URL = 'ws://localhost:8765';

    // Live data from server
    let liveData = {
        rpm: 0, temperature: 25.0,
        vib_x: 0, vib_y: 0, vib_z: 0, vib_rms: 0,
        encoder_count: 0, hall_state: 0, status: 0,
        source: 'none', connected: false, fpga_processed: false,
    };

    // Simulation state
    let simMotor = {
        rpm: 0, targetRPM: 0, powered: false, direction: 1,
        voltage: 24, load: 0, friction: 0.001,
        temperature: 25, theta: 0, time: 0,
        vib_x: 0, vib_y: 0, vib_z: 1.0, vib_rms: 0,
        encoder_count: 0, hall_state: 0,
    };

    // Diagnostics
    let diagnostics = {
        peakRPM: 0, maxTemp: 25, maxVib: 0,
        totalRevolutions: 0, runtimeMs: 0, anomalies: 0,
        motorRunning: false, runStartTime: 0,
    };

    let startTime = Date.now();

    // ===== INIT =====
    function init() {
        const canvas = document.getElementById('motor-canvas');
        view3d = new Motor3DView(canvas);

        gauges = new GaugeRenderer();
        initGauges();

        charts = new TelemetryCharts();

        bindControls();
        requestAnimationFrame(loop);
    }

    // ===== GAUGES =====
    function initGauges() {
        gauges.register('rpm', document.getElementById('gauge-rpm-canvas'), {
            min: 0, max: 4500, color: '#00d4ff', bgColor: '#1e2940'
        });
        gauges.register('temp', document.getElementById('gauge-temp-canvas'), {
            min: 0, max: 100, color: '#ff9100', bgColor: '#1e2940'
        });
        gauges.register('vibration', document.getElementById('gauge-vib-canvas'), {
            min: 0, max: 3, color: '#ff3d71', bgColor: '#1e2940'
        });
        gauges.register('encoder', document.getElementById('gauge-enc-canvas'), {
            min: 0, max: 100000, color: '#7b61ff', bgColor: '#1e2940'
        });
        gauges.register('health', document.getElementById('gauge-health-canvas'), {
            min: 0, max: 100, color: '#00e676', bgColor: '#1e2940'
        });
    }

    // ===== WEBSOCKET =====
    function connectWebSocket() {
        if (wsConnection && (wsConnection.readyState === WebSocket.OPEN || wsConnection.readyState === WebSocket.CONNECTING)) {
            return;
        }

        updateConnectionUI('connecting');

        try {
            wsConnection = new WebSocket(WS_URL);

            wsConnection.onopen = () => {
                wsConnected = true;
                updateConnectionUI('connected');
                console.log('[WS] Connected to server');
                if (wsReconnectTimer) {
                    clearTimeout(wsReconnectTimer);
                    wsReconnectTimer = null;
                }
            };

            wsConnection.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    if (msg.type === 'sensor_data' || msg.type === 'init') {
                        liveData = { ...liveData, ...msg.data };
                    }
                } catch (e) {
                    console.warn('[WS] Parse error:', e);
                }
            };

            wsConnection.onclose = () => {
                wsConnected = false;
                updateConnectionUI('disconnected');
                console.log('[WS] Disconnected');
                // Auto-reconnect after 3 seconds
                wsReconnectTimer = setTimeout(() => connectWebSocket(), 3000);
            };

            wsConnection.onerror = (err) => {
                console.warn('[WS] Error:', err);
                wsConnected = false;
                updateConnectionUI('disconnected');
            };

        } catch (e) {
            console.error('[WS] Failed to connect:', e);
            updateConnectionUI('disconnected');
        }
    }

    function disconnectWebSocket() {
        if (wsReconnectTimer) {
            clearTimeout(wsReconnectTimer);
            wsReconnectTimer = null;
        }
        if (wsConnection) {
            wsConnection.close();
            wsConnection = null;
        }
        wsConnected = false;
        updateConnectionUI('disconnected');
    }

    function sendWSCommand(command) {
        if (wsConnection && wsConnection.readyState === WebSocket.OPEN) {
            wsConnection.send(JSON.stringify({ type: 'command', command: command }));
        }
    }

    function updateConnectionUI(state) {
        const dot = document.querySelector('#connection-status .conn-dot');
        const text = document.querySelector('#connection-status .conn-text');
        const btn = document.getElementById('connect-btn');

        dot.className = 'conn-dot ' + state;

        const labels = {
            connected: 'CONNECTED',
            connecting: 'CONNECTING...',
            disconnected: 'DISCONNECTED',
        };
        text.textContent = labels[state] || 'DISCONNECTED';

        if (btn) {
            if (state === 'connected') {
                btn.textContent = '✓ Connected';
                btn.classList.add('connected');
            } else {
                btn.textContent = 'Connect to Server';
                btn.classList.remove('connected');
            }
        }

        // Update data source display
        const sourceEl = document.getElementById('data-source');
        const fpgaEl = document.getElementById('fpga-status');
        if (sourceEl) {
            sourceEl.textContent = liveData.source === 'serial' ? 'Hardware (Serial)' :
                                   liveData.source === 'simulation' ? 'Server Simulation' : '—';
        }
        if (fpgaEl) {
            fpgaEl.textContent = liveData.fpga_processed ? '✓ Active' : '—';
        }
    }

    // ===== CONTROLS =====
    function bindControls() {
        // Mode toggle
        document.getElementById('mode-live').addEventListener('click', () => setMode('live'));
        document.getElementById('mode-sim').addEventListener('click', () => setMode('simulation'));

        // Connect button
        document.getElementById('connect-btn').addEventListener('click', () => {
            if (wsConnected) {
                disconnectWebSocket();
            } else {
                connectWebSocket();
            }
        });

        // Power toggle (simulation mode)
        const powerBtn = document.getElementById('motor-power-btn');
        powerBtn.addEventListener('click', () => {
            simMotor.powered = !simMotor.powered;
            simMotor.targetRPM = simMotor.powered ? (simMotor.voltage / 24.0) * 3600 : 0;
            powerBtn.classList.toggle('active', simMotor.powered);
            document.getElementById('power-state-text').textContent = simMotor.powered ? 'ON' : 'OFF';

            // Also send to server if in live mode
            if (appMode === 'live') {
                sendWSCommand(simMotor.powered ? 'power_on' : 'power_off');
            }
        });

        // Direction
        document.getElementById('dir-cw').addEventListener('click', () => {
            simMotor.direction = 1;
            document.getElementById('dir-cw').classList.add('active');
            document.getElementById('dir-ccw').classList.remove('active');
        });
        document.getElementById('dir-ccw').addEventListener('click', () => {
            simMotor.direction = -1;
            document.getElementById('dir-ccw').classList.add('active');
            document.getElementById('dir-cw').classList.remove('active');
        });

        // Sliders
        bindSlider('voltage-slider', 'voltage-input', (v) => {
            simMotor.voltage = v;
            if (simMotor.powered) simMotor.targetRPM = (v / 24.0) * 3600;
        });
        bindSlider('load-slider', 'load-input', (v) => { simMotor.load = v; });
        bindSlider('friction-slider', 'friction-input', (v) => { simMotor.friction = v; });

        // View buttons
        document.getElementById('view-front').addEventListener('click', () => view3d.setView('front'));
        document.getElementById('view-side').addEventListener('click', () => view3d.setView('side'));
        document.getElementById('view-top').addEventListener('click', () => view3d.setView('top'));
        document.getElementById('view-iso').addEventListener('click', () => view3d.setView('iso'));

        // Reset
        document.getElementById('reset-btn').addEventListener('click', () => {
            simMotor.rpm = 0;
            simMotor.theta = 0;
            simMotor.temperature = 25;
            simMotor.encoder_count = 0;
            diagnostics = { peakRPM: 0, maxTemp: 25, maxVib: 0, totalRevolutions: 0, runtimeMs: 0, anomalies: 0 };
            charts.reset();
            view3d.setView('iso');
        });

        // Auto-connect in live mode
        setMode('live');
    }

    function bindSlider(sliderId, inputId, callback) {
        const slider = document.getElementById(sliderId);
        const input = document.getElementById(inputId);
        if (!slider || !input) return;

        slider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            input.value = val;
            callback(val);
        });

        input.addEventListener('change', (e) => {
            let val = parseFloat(e.target.value);
            val = Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), val));
            e.target.value = val;
            slider.value = val;
            callback(val);
        });
    }

    function setMode(mode) {
        appMode = mode;
        document.getElementById('mode-live').classList.toggle('active', mode === 'live');
        document.getElementById('mode-sim').classList.toggle('active', mode === 'simulation');

        // Show/hide sim controls
        const simControls = document.getElementById('sim-controls');
        const simParams = document.getElementById('sim-params');
        if (simControls) simControls.style.display = mode === 'simulation' ? 'block' : 'block';
        if (simParams) simParams.style.display = mode === 'simulation' ? 'block' : 'block';

        if (mode === 'live') {
            connectWebSocket();
        }
    }

    // ===== SIMULATION ENGINE =====
    function stepSimulation(dt) {
        if (dt <= 0) return;

        // RPM dynamics (simple first-order)
        const loadEffect = simMotor.load * 500;
        const effectiveTarget = Math.max(0, simMotor.targetRPM - loadEffect) * simMotor.direction;
        const tau = 0.8; // time constant
        simMotor.rpm += (effectiveTarget - simMotor.rpm) * (dt / tau);
        if (Math.abs(simMotor.rpm) < 0.5 && !simMotor.powered) simMotor.rpm = 0;

        // Temperature — rises toward target based on RPM, cools when idle
        const targetTemp = 25 + (Math.abs(simMotor.rpm) / 4000) * 50;
        simMotor.temperature += (targetTemp - simMotor.temperature) * Math.min(dt * 0.4, 0.1);
        simMotor.temperature = Math.max(25, simMotor.temperature);

        // Vibration — zero when motor off, scales with RPM
        const vibBase = (Math.abs(simMotor.rpm) / 4000) * 0.3;
        const noiseScale = Math.abs(simMotor.rpm) / 4000;
        if (Math.abs(simMotor.rpm) < 5) {
            simMotor.vib_x = 0;
            simMotor.vib_y = 0;
            simMotor.vib_z = 1.0;
            simMotor.vib_rms = 0;
        } else {
            simMotor.vib_x = vibBase * Math.sin(simMotor.time * 120) + (Math.random() - 0.5) * 0.04 * noiseScale;
            simMotor.vib_y = vibBase * Math.cos(simMotor.time * 120) + (Math.random() - 0.5) * 0.04 * noiseScale;
            simMotor.vib_z = 1.0 + vibBase * Math.sin(simMotor.time * 60) + (Math.random() - 0.5) * 0.02 * noiseScale;
            simMotor.vib_rms = Math.sqrt(simMotor.vib_x ** 2 + simMotor.vib_y ** 2 + (simMotor.vib_z - 1) ** 2);
        }

        // Encoder
        simMotor.encoder_count += Math.abs(simMotor.rpm) * 20 / 60 * dt;

        // Hall state
        if (Math.abs(simMotor.rpm) > 10) {
            const stepsPerSec = Math.abs(simMotor.rpm) / 60 * 6;
            simMotor.hall_state = Math.floor(simMotor.time * stepsPerSec) % 6 + 1;
        } else {
            simMotor.hall_state = 0;
        }

        // Angle
        simMotor.theta += (simMotor.rpm / 60) * 2 * Math.PI * dt;
        simMotor.theta %= (2 * Math.PI);
    }

    // ===== CURRENT DATA =====
    function getCurrentData() {
        if (appMode === 'live' && wsConnected && liveData.connected) {
            return {
                rpm: liveData.rpm || 0,
                temperature: liveData.temperature || 25,
                vib_x: liveData.vib_x || 0,
                vib_y: liveData.vib_y || 0,
                vib_z: liveData.vib_z || 1.0,
                vib_rms: liveData.vib_rms || 0,
                encoder_count: liveData.encoder_count || 0,
                hall_state: liveData.hall_state || 0,
                status: liveData.status || 0,
                theta: (liveData.rpm || 0) > 0 ? null : 0, // null = use auto-rotation
            };
        } else {
            return {
                rpm: simMotor.rpm,
                temperature: simMotor.temperature,
                vib_x: simMotor.vib_x,
                vib_y: simMotor.vib_y,
                vib_z: simMotor.vib_z,
                vib_rms: simMotor.vib_rms,
                encoder_count: Math.floor(simMotor.encoder_count),
                hall_state: simMotor.hall_state,
                status: simMotor.powered ? (Math.abs(simMotor.rpm) > 10 ? 1 : 0) : 0,
                theta: simMotor.theta,
            };
        }
    }

    // ===== UI UPDATES =====
    function updateHallIndicator(hallState) {
        const hallA = document.getElementById('hall-a');
        const hallB = document.getElementById('hall-b');
        const hallC = document.getElementById('hall-c');

        // Hall state is encoded as 3 bits: CBA
        hallA.classList.toggle('active', (hallState >> 2) & 1);
        hallB.classList.toggle('active', (hallState >> 1) & 1);
        hallC.classList.toggle('active', hallState & 1);
    }

    function updateVibrationBars(data) {
        // Map -3g to +3g → 0% to 100%
        const mapG = (g) => ((g + 3) / 6) * 100;

        const xBar = document.getElementById('vib-x-bar');
        const yBar = document.getElementById('vib-y-bar');
        const zBar = document.getElementById('vib-z-bar');

        if (xBar) xBar.style.width = Math.max(0, Math.min(100, mapG(data.vib_x))) + '%';
        if (yBar) yBar.style.width = Math.max(0, Math.min(100, mapG(data.vib_y))) + '%';
        if (zBar) zBar.style.width = Math.max(0, Math.min(100, mapG(data.vib_z))) + '%';

        const xVal = document.getElementById('vib-x-val');
        const yVal = document.getElementById('vib-y-val');
        const zVal = document.getElementById('vib-z-val');

        if (xVal) xVal.textContent = data.vib_x.toFixed(3) + ' g';
        if (yVal) yVal.textContent = data.vib_y.toFixed(3) + ' g';
        if (zVal) zVal.textContent = data.vib_z.toFixed(3) + ' g';
    }

    function updateMotorStateBadge(data) {
        const badge = document.getElementById('motor-state-badge');
        const stateText = badge.querySelector('.state-text');

        let state = 'idle';
        const absRPM = Math.abs(data.rpm);

        if (data.status === 3) state = 'fault';
        else if (data.status === 2) state = 'overloaded';
        else if (absRPM > 100) state = 'running';
        else if (absRPM > 5) state = 'accelerating';
        else if (data.status === 1) state = 'starting';

        badge.className = 'motor-state-badge ' + state;
        const labels = {
            idle: 'IDLE', starting: 'STARTING', accelerating: 'ACCELERATING',
            running: 'RUNNING', overloaded: 'WARNING', fault: 'FAULT',
        };
        stateText.textContent = labels[state] || 'IDLE';
    }

    function updateDiagnostics(data, dt) {
        const absRPM = Math.abs(data.rpm);

        if (absRPM > diagnostics.peakRPM) diagnostics.peakRPM = absRPM;
        if (data.temperature > diagnostics.maxTemp) diagnostics.maxTemp = data.temperature;
        if (data.vib_rms > diagnostics.maxVib) diagnostics.maxVib = data.vib_rms;

        diagnostics.totalRevolutions += absRPM / 60 * dt;

        if (absRPM > 10) {
            diagnostics.runtimeMs += dt * 1000;
        }

        // Count anomalies
        if (data.temperature > 70 || data.vib_rms > 2.5) {
            diagnostics.anomalies++;
        }

        // Calculate health score (100 = perfect)
        let health = 100;
        if (data.temperature > 50) health -= (data.temperature - 50) * 0.5;
        if (data.vib_rms > 0.5) health -= (data.vib_rms - 0.5) * 20;
        health = Math.max(0, Math.min(100, health));

        // Update UI
        document.getElementById('data-peak-rpm').textContent = Math.round(diagnostics.peakRPM) + ' RPM';
        document.getElementById('data-max-temp').textContent = diagnostics.maxTemp.toFixed(1) + ' °C';
        document.getElementById('data-max-vib').textContent = diagnostics.maxVib.toFixed(3) + ' g';
        document.getElementById('data-total-rev').textContent = Math.round(diagnostics.totalRevolutions);

        const runtimeSec = diagnostics.runtimeMs / 1000;
        if (runtimeSec < 60) {
            document.getElementById('data-runtime').textContent = runtimeSec.toFixed(1) + 's';
        } else {
            document.getElementById('data-runtime').textContent = (runtimeSec / 60).toFixed(1) + ' min';
        }

        document.getElementById('data-anomalies').textContent = diagnostics.anomalies;

        return health;
    }

    // ===== MAIN LOOP =====
    function loop(timestamp) {
        requestAnimationFrame(loop);

        if (!lastTime) lastTime = timestamp;
        const dtMs = Math.min(timestamp - lastTime, 50);
        const dt = dtMs / 1000;
        lastTime = timestamp;

        // FPS
        fpsFrames++;
        fpsTime += dtMs;
        if (fpsTime >= 1000) {
            document.getElementById('fps-value').textContent = fpsFrames;
            fpsFrames = 0;
            fpsTime = 0;
        }

        // Uptime
        const uptime = (Date.now() - startTime) / 1000;
        document.getElementById('sim-time-value').textContent = uptime.toFixed(1) + 's';

        // Step simulation (always, for fallback)
        stepSimulation(dt);

        // Get current data (live or sim)
        const data = getCurrentData();

        // Update 3D view
        const rpmForRotation = data.rpm;
        if (data.theta !== null) {
            view3d.update({ theta: data.theta, Ia: Math.abs(rpmForRotation) / 1000 }, dt);
        } else {
            // Auto-rotate based on RPM
            const autoTheta = (timestamp / 1000) * (rpmForRotation / 60) * 2 * Math.PI;
            view3d.update({ theta: autoTheta % (2 * Math.PI), Ia: Math.abs(rpmForRotation) / 1000 }, dt);
        }
        view3d.render();

        // Update gauges
        const absRPM = Math.abs(data.rpm);
        const health = updateDiagnostics(data, dt);

        gauges.setValue('rpm', absRPM);
        gauges.setValue('temp', data.temperature);
        gauges.setValue('vibration', data.vib_rms);
        gauges.setValue('encoder', data.encoder_count % 100000);
        gauges.setValue('health', health);
        gauges.renderAll();

        // Update gauge text
        document.getElementById('gauge-rpm-value').textContent = Math.round(absRPM);
        document.getElementById('gauge-temp-value').textContent = data.temperature.toFixed(1);
        document.getElementById('gauge-vib-value').textContent = data.vib_rms.toFixed(3);
        document.getElementById('gauge-enc-value').textContent = data.encoder_count;
        document.getElementById('gauge-health-value').textContent = Math.round(health);

        // Update hall sensors
        updateHallIndicator(data.hall_state);

        // Update vibration bars
        updateVibrationBars(data);

        // Update motor state badge
        updateMotorStateBadge(data);

        // Update charts
        chartUpdateCounter++;
        if (chartUpdateCounter >= CHART_UPDATE_INTERVAL) {
            chartUpdateCounter = 0;
            charts.pushData(data);
            charts.update();
        }

        // Update connection info
        if (appMode === 'live' && wsConnected) {
            const sourceEl = document.getElementById('data-source');
            const fpgaEl = document.getElementById('fpga-status');
            if (sourceEl) {
                sourceEl.textContent = liveData.source === 'serial' ? 'Hardware (Serial)' :
                                       liveData.source === 'simulation' ? 'Server Sim' : '—';
            }
            if (fpgaEl) {
                fpgaEl.textContent = liveData.fpga_processed ? '✓ Active' : 'Bypass';
            }
        }
    }

    // ===== START =====
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
