/**
 * DC Motor Physics Engine
 * 
 * Simulates a separately-excited DC motor using the following equations:
 * 
 * Electrical:  V = Ia*Ra + La*(dIa/dt) + Ke*ω
 * Mechanical:  J*(dω/dt) = Kt*Ia - TL - B*ω
 * 
 * Where:
 *   V  = Applied voltage (V)
 *   Ia = Armature current (A)
 *   Ra = Armature resistance (Ω)
 *   La = Armature inductance (H)
 *   Ke = Back-EMF constant (V·s/rad)
 *   Kt = Torque constant (Nm/A) — for a DC motor Ke ≈ Kt
 *   ω  = Angular velocity (rad/s)
 *   J  = Rotor moment of inertia (kg·m²)
 *   TL = Load torque (Nm)
 *   B  = Viscous friction coefficient (Nm·s/rad)
 * 
 * Integration: 4th-order Runge-Kutta (RK4)
 */

class DCMotorPhysics {
    constructor() {
        // Motor Parameters (defaults: small 12V DC motor)
        this.params = {
            voltage: 12.0,         // Applied voltage (V)
            Ra: 1.0,               // Armature resistance (Ω)
            La: 0.005,             // Armature inductance (H) — 5 mH
            Kt: 0.05,             // Torque constant (Nm/A)
            Ke: 0.05,             // Back-EMF constant (V·s/rad) — same as Kt
            J: 0.01,              // Moment of inertia (kg·m²)
            B: 0.001,             // Viscous friction (Nm·s/rad)
            TL: 0.0,              // Load torque (Nm)
        };

        // State variables
        this.state = {
            Ia: 0,                // Armature current (A)
            omega: 0,             // Angular velocity (rad/s)
            theta: 0,             // Shaft angle (rad)
        };

        // Derived quantities
        this.derived = {
            backEMF: 0,           // Back EMF (V)
            torqueEM: 0,          // Electromagnetic torque (Nm)
            powerInput: 0,        // Input power (W)
            powerOutput: 0,       // Mechanical output power (W)
            powerLossCopper: 0,   // I²R losses (W)
            powerLossFriction: 0, // Friction losses (W)
            efficiency: 0,        // Efficiency (%)
            rpm: 0,               // Speed in RPM
        };

        // Control
        this.isPowered = false;
        this.direction = 1;       // 1 = CW, -1 = CCW
        this.simTime = 0;

        // Limits
        this.maxCurrent = 50;     // Current limit (A) for safety
        this.maxRPM = 20000;      // RPM limit
    }

    /**
     * Set motor parameters
     */
    setParam(key, value) {
        if (key in this.params) {
            this.params[key] = value;
            // Keep Ke = Kt for DC motor
            if (key === 'Kt') {
                this.params.Ke = value;
            }
        }
    }

    /**
     * Load a preset configuration
     */
    loadPreset(presetName) {
        const presets = {
            small: {
                voltage: 12, Ra: 1.0, La: 0.005, Kt: 0.05, Ke: 0.05,
                J: 0.01, B: 0.001, TL: 0.0
            },
            medium: {
                voltage: 24, Ra: 0.5, La: 0.01, Kt: 0.1, Ke: 0.1,
                J: 0.05, B: 0.005, TL: 0.0
            },
            large: {
                voltage: 48, Ra: 0.2, La: 0.02, Kt: 0.2, Ke: 0.2,
                J: 0.2, B: 0.01, TL: 0.0
            },
            servo: {
                voltage: 24, Ra: 0.8, La: 0.003, Kt: 0.08, Ke: 0.08,
                J: 0.005, B: 0.002, TL: 0.0
            }
        };

        if (presets[presetName]) {
            this.params = { ...presets[presetName] };
        }
        return this.params;
    }

    /**
     * Compute derivatives for RK4
     *   x = [Ia, omega]
     *   returns [dIa/dt, domega/dt]
     */
    computeDerivatives(Ia, omega, V) {
        const { Ra, La, Ke, Kt, J, B, TL } = this.params;

        // Electrical equation: La * dIa/dt = V - Ia*Ra - Ke*omega
        const backEMF = Ke * omega;
        const dIa_dt = (V - Ia * Ra - backEMF) / La;

        // Mechanical equation: J * domega/dt = Kt*Ia - TL*sign(omega) - B*omega
        const torqueEM = Kt * Ia;
        const torqueLoad = TL * (omega > 0.01 ? 1 : (omega < -0.01 ? -1 : 0));
        const domega_dt = (torqueEM - torqueLoad - B * omega) / J;

        return [dIa_dt, domega_dt];
    }

    /**
     * Step the simulation forward using RK4 integration
     */
    step(dt) {
        if (!dt || dt <= 0) return;

        // Clamp dt to prevent instability
        const maxDt = 0.001; // 1ms max step
        const steps = Math.ceil(dt / maxDt);
        const h = dt / steps;

        const V = this.isPowered ? this.params.voltage * this.direction : 0;

        for (let s = 0; s < steps; s++) {
            let { Ia, omega } = this.state;

            // RK4 integration
            const [k1_Ia, k1_omega] = this.computeDerivatives(Ia, omega, V);

            const [k2_Ia, k2_omega] = this.computeDerivatives(
                Ia + 0.5 * h * k1_Ia,
                omega + 0.5 * h * k1_omega, V
            );

            const [k3_Ia, k3_omega] = this.computeDerivatives(
                Ia + 0.5 * h * k2_Ia,
                omega + 0.5 * h * k2_omega, V
            );

            const [k4_Ia, k4_omega] = this.computeDerivatives(
                Ia + h * k3_Ia,
                omega + h * k3_omega, V
            );

            // Update state
            this.state.Ia += (h / 6) * (k1_Ia + 2 * k2_Ia + 2 * k3_Ia + k4_Ia);
            this.state.omega += (h / 6) * (k1_omega + 2 * k2_omega + 2 * k3_omega + k4_omega);

            // Current limiting (simulates protection)
            this.state.Ia = Math.max(-this.maxCurrent, Math.min(this.maxCurrent, this.state.Ia));

            // Speed limiting
            const maxOmega = (this.maxRPM * 2 * Math.PI) / 60;
            this.state.omega = Math.max(-maxOmega, Math.min(maxOmega, this.state.omega));
        }

        // Update angle
        this.state.theta += this.state.omega * dt;
        // Keep theta in [0, 2π]
        this.state.theta = this.state.theta % (2 * Math.PI);
        if (this.state.theta < 0) this.state.theta += 2 * Math.PI;

        // Update simulation time
        this.simTime += dt;

        // Calculate derived quantities
        this.updateDerived(V);
    }

    /**
     * Update derived quantities
     */
    updateDerived(V) {
        const { Ia, omega } = this.state;
        const { Ra, Ke, Kt, B, TL } = this.params;

        this.derived.backEMF = Ke * omega;
        this.derived.torqueEM = Kt * Ia;
        this.derived.rpm = (omega * 60) / (2 * Math.PI);

        // Power calculations
        this.derived.powerInput = Math.abs(V * Ia);
        this.derived.powerLossCopper = Ia * Ia * Ra;
        this.derived.powerLossFriction = B * omega * omega;
        this.derived.powerOutput = Math.abs(this.derived.torqueEM * omega) - this.derived.powerLossFriction;
        if (this.derived.powerOutput < 0) this.derived.powerOutput = 0;

        // Efficiency
        if (this.derived.powerInput > 0.01) {
            this.derived.efficiency = (this.derived.powerOutput / this.derived.powerInput) * 100;
            this.derived.efficiency = Math.max(0, Math.min(100, this.derived.efficiency));
        } else {
            this.derived.efficiency = 0;
        }
    }

    /**
     * Get steady-state calculations
     */
    getSteadyState() {
        const { voltage, Ra, Ke, Kt, B, J, TL } = this.params;

        // No-load speed: V = Ke*ω → ω = V/Ke (neglecting friction)
        const noLoadOmega = voltage / Ke;
        const noLoadRPM = (noLoadOmega * 60) / (2 * Math.PI);

        // Stall current: V = Ia*Ra → Ia = V/Ra
        const stallCurrent = voltage / Ra;

        // Stall torque: T = Kt * Ia_stall
        const stallTorque = Kt * stallCurrent;

        // Electrical time constant: τe = La/Ra
        const elecTC = this.params.La / Ra;

        // Mechanical time constant: τm = J*Ra / (Kt*Ke)
        const mechTC = J * Ra / (Kt * Ke);

        // Peak efficiency (approximate): η_max at ω = ω_noload * (1 - sqrt(1 - ...))
        // Simple approximation
        const peakEff = (1 - Math.sqrt(Ra * TL / (voltage * Kt))) * 100;

        return {
            noLoadSpeed: noLoadRPM.toFixed(0) + ' RPM',
            stallCurrent: stallCurrent.toFixed(2) + ' A',
            stallTorque: stallTorque.toFixed(3) + ' Nm',
            elecTimeConst: (elecTC * 1000).toFixed(2) + ' ms',
            mechTimeConst: mechTC.toFixed(3) + ' s',
            peakEfficiency: (peakEff > 0 && peakEff <= 100) ? peakEff.toFixed(1) + ' %' : '—'
        };
    }

    /**
     * Get motor state (for UI display)
     */
    getMotorState() {
        const absRPM = Math.abs(this.derived.rpm);
        const absOmega = Math.abs(this.state.omega);
        const stallTorque = this.params.Kt * (this.params.voltage / this.params.Ra);
        const loadRatio = this.params.TL / stallTorque;

        if (!this.isPowered && absRPM < 1) return 'idle';
        if (!this.isPowered && absRPM >= 1) return 'coasting';
        if (this.isPowered && absRPM < 5 && Math.abs(this.state.Ia) > 0.1) return 'stalled';
        if (this.isPowered && loadRatio > 0.9) return 'overloaded';
        if (this.isPowered && absRPM > 10) {
            // Check if still accelerating
            const noLoadOmega = this.params.voltage / this.params.Ke;
            if (absOmega < noLoadOmega * 0.95) return 'accelerating';
            return 'running';
        }
        if (this.isPowered) return 'starting';
        return 'idle';
    }

    /**
     * Reset simulation
     */
    reset() {
        this.state.Ia = 0;
        this.state.omega = 0;
        this.state.theta = 0;
        this.simTime = 0;
        this.updateDerived(0);
    }
}

// Export
window.DCMotorPhysics = DCMotorPhysics;
