/**
 * BLDC Motor 3D Visualization — Bright Industrial Model
 * Uses Three.js to render a detailed BLDC motor
 */

class Motor3DView {
    constructor(canvas) {
        this.canvas = canvas;
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this.motorGroup = null;
        this.rotorGroup = null;
        this.sparkPoints = null;
        this.sparkGeometry = null;
        this.accentLight = null;
        this.init();
    }

    init() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0e17);
        this.scene.fog = new THREE.FogExp2(0x0a0e17, 0.035);

        const container = this.canvas.parentElement;
        const w = container.clientWidth || 800;
        const h = container.clientHeight || 500;

        this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
        this.camera.position.set(4, 3, 5);
        this.camera.lookAt(0, 0, 0);

        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.8;

        this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.minDistance = 2;
        this.controls.maxDistance = 15;
        this.controls.target.set(0, 0, 0);

        this.setupLighting();
        this.setupEnvironment();
        this.buildMotor();

        window.addEventListener('resize', () => this.onResize());
        this.onResize();
    }

    setupLighting() {
        this.scene.add(new THREE.AmbientLight(0x4466aa, 1.0));
        this.scene.add(new THREE.HemisphereLight(0x88aaff, 0x223344, 0.8));

        const key = new THREE.DirectionalLight(0xffffff, 1.5);
        key.position.set(5, 8, 4);
        key.castShadow = true;
        key.shadow.mapSize.set(2048, 2048);
        this.scene.add(key);

        const fill = new THREE.DirectionalLight(0x88aaff, 0.6);
        fill.position.set(-4, 3, -3);
        this.scene.add(fill);

        const rim = new THREE.DirectionalLight(0x00d4ff, 0.8);
        rim.position.set(-2, 5, -5);
        this.scene.add(rim);

        this.accentLight = new THREE.PointLight(0x00d4ff, 0.6, 10);
        this.accentLight.position.set(0, 2, 3);
        this.scene.add(this.accentLight);
    }

    setupEnvironment() {
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(20, 20),
            new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9, metalness: 0.1 })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -1.5;
        ground.receiveShadow = true;
        this.scene.add(ground);

        const grid = new THREE.GridHelper(12, 24, 0x2a3f5f, 0x1a2a44);
        grid.position.y = -1.49;
        this.scene.add(grid);
    }

    buildMotor() {
        this.motorGroup = new THREE.Group();
        this.scene.add(this.motorGroup);

        // --- MATERIALS (bright & visible) ---
        const housingMat = new THREE.MeshStandardMaterial({ color: 0x5a6a80, roughness: 0.35, metalness: 0.8 });
        const endCapMat = new THREE.MeshStandardMaterial({ color: 0x6a7a90, roughness: 0.3, metalness: 0.85 });
        const shaftMat = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.15, metalness: 0.95 });
        const copperMat = new THREE.MeshStandardMaterial({ color: 0xe88844, roughness: 0.3, metalness: 0.85 });
        const magnetMat = new THREE.MeshStandardMaterial({ color: 0x445566, roughness: 0.5, metalness: 0.5 });
        const rotorMat = new THREE.MeshStandardMaterial({ color: 0x7888a0, roughness: 0.4, metalness: 0.7 });
        const footMat = new THREE.MeshStandardMaterial({ color: 0x556677, roughness: 0.4, metalness: 0.7 });
        const termMat = new THREE.MeshStandardMaterial({ color: 0xeecc44, roughness: 0.25, metalness: 0.9 });
        const hallMat = new THREE.MeshStandardMaterial({ color: 0x00e676, emissive: 0x00e676, emissiveIntensity: 0.4, roughness: 0.5 });
        const accentMat = new THREE.MeshStandardMaterial({ color: 0x00d4ff, emissive: 0x00d4ff, emissiveIntensity: 0.5, roughness: 0.5 });
        const plateMat = new THREE.MeshStandardMaterial({ color: 0x8899aa, roughness: 0.25, metalness: 0.8 });

        // === STATOR HOUSING ===
        const housing = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 2.4, 32), housingMat);
        housing.rotation.z = Math.PI / 2;
        housing.castShadow = true;
        this.motorGroup.add(housing);

        // Detail rings
        [-1, 0, 1].forEach(i => {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.025, 8, 32), endCapMat);
            ring.position.x = i * 0.8;
            ring.rotation.y = Math.PI / 2;
            this.motorGroup.add(ring);
        });

        // Cooling fins
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.03), endCapMat);
            fin.position.y = Math.cos(a) * 1.04;
            fin.position.z = Math.sin(a) * 1.04;
            fin.rotation.x = a;
            this.motorGroup.add(fin);
        }

        // End caps
        const ecGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.15, 32);
        const fc = new THREE.Mesh(ecGeo, endCapMat); fc.rotation.z = Math.PI / 2; fc.position.x = 1.28; this.motorGroup.add(fc);
        const rc = new THREE.Mesh(ecGeo, endCapMat); rc.rotation.z = Math.PI / 2; rc.position.x = -1.28; this.motorGroup.add(rc);

        // Bearing housings
        const bhGeo = new THREE.CylinderGeometry(0.3, 0.35, 0.2, 32);
        const fb = new THREE.Mesh(bhGeo, endCapMat); fb.rotation.z = Math.PI / 2; fb.position.x = 1.4; this.motorGroup.add(fb);
        const rb = new THREE.Mesh(bhGeo, endCapMat); rb.rotation.z = Math.PI / 2; rb.position.x = -1.4; this.motorGroup.add(rb);

        // === STATOR WINDINGS (BLDC has stator windings, not rotor) ===
        for (let phase = 0; phase < 3; phase++) {
            const phaseColors = [0xe88844, 0xee6644, 0xdd9944]; // copper tones per phase
            const pMat = new THREE.MeshStandardMaterial({ color: phaseColors[phase], roughness: 0.3, metalness: 0.85 });
            for (let slot = 0; slot < 4; slot++) {
                const a = ((phase * 4 + slot) / 12) * Math.PI * 2;
                const winding = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 8, 12), pMat);
                winding.position.x = (slot % 2 === 0 ? 0.35 : -0.35);
                winding.position.y = Math.cos(a) * 0.82;
                winding.position.z = Math.sin(a) * 0.82;
                winding.rotation.y = Math.PI / 2;
                winding.rotation.z = a;
                this.motorGroup.add(winding);
            }
        }

        // === ROTOR (permanent magnets — rotates) ===
        this.rotorGroup = new THREE.Group();
        this.motorGroup.add(this.rotorGroup);

        const rotorCore = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.8, 24), rotorMat);
        rotorCore.rotation.z = Math.PI / 2;
        this.rotorGroup.add(rotorCore);

        // Permanent magnets on rotor (BLDC has magnets on rotor)
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const isN = i % 2 === 0;
            const mMat = new THREE.MeshStandardMaterial({
                color: isN ? 0x4466aa : 0xaa4444, roughness: 0.5, metalness: 0.6
            });
            const mag = new THREE.Mesh(
                new THREE.CylinderGeometry(0.58, 0.58, 1.6, 8, 1, false, a - 0.15, 0.3), mMat
            );
            mag.rotation.z = Math.PI / 2;
            this.rotorGroup.add(mag);
        }

        // === SHAFT ===
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.0, 16), shaftMat);
        shaft.rotation.z = Math.PI / 2;
        shaft.castShadow = true;
        this.rotorGroup.add(shaft);

        // Keyway
        const kw = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 0.03), shaftMat);
        kw.position.set(1.2, 0.08, 0);
        this.rotorGroup.add(kw);

        // === HALL SENSORS (3 small green chips on stator) ===
        for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI * 2;
            const hall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.08), hallMat);
            hall.position.x = -1.15;
            hall.position.y = Math.cos(a) * 0.7;
            hall.position.z = Math.sin(a) * 0.7;
            this.motorGroup.add(hall);
        }

        // === ENCODER DISC (on shaft rear) ===
        const encDisc = new THREE.Mesh(
            new THREE.CylinderGeometry(0.25, 0.25, 0.02, 32), plateMat
        );
        encDisc.rotation.z = Math.PI / 2;
        encDisc.position.x = -1.7;
        this.rotorGroup.add(encDisc);

        // Encoder slots
        for (let i = 0; i < 20; i++) {
            const a = (i / 20) * Math.PI * 2;
            const slot = new THREE.Mesh(
                new THREE.BoxGeometry(0.03, 0.04, 0.005),
                new THREE.MeshBasicMaterial({ color: 0x000000 })
            );
            slot.position.x = -1.71;
            slot.position.y = Math.cos(a) * 0.2;
            slot.position.z = Math.sin(a) * 0.2;
            this.rotorGroup.add(slot);
        }

        // Encoder sensor (IR emitter/detector)
        const encSensor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.06), accentMat);
        encSensor.position.set(-1.72, 0.2, 0);
        this.motorGroup.add(encSensor);

        // === COOLING FAN (rear) ===
        const fanGroup = new THREE.Group();
        fanGroup.position.x = -1.5;
        this.rotorGroup.add(fanGroup);

        const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 16), endCapMat);
        fanHub.rotation.z = Math.PI / 2;
        fanGroup.add(fanHub);

        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.1), endCapMat);
            blade.position.y = Math.cos(a) * 0.25;
            blade.position.z = Math.sin(a) * 0.25;
            blade.rotation.x = a + 0.3;
            fanGroup.add(blade);
        }

        // Fan guard
        const guard = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.015, 8, 24), shaftMat);
        guard.rotation.y = Math.PI / 2;
        guard.position.x = -0.05;
        fanGroup.add(guard);

        // === TERMINAL BOX ===
        const tBox = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.55), housingMat);
        tBox.position.set(0, 1.12, 0);
        tBox.castShadow = true;
        this.motorGroup.add(tBox);

        // Wire terminals (3 phases for BLDC: U, V, W)
        const phaseLabels = [0xff4444, 0xffaa00, 0x4488ff]; // R, Y, B
        for (let i = 0; i < 3; i++) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), termMat);
            post.position.set(0, 1.3, -0.15 + i * 0.15);
            this.motorGroup.add(post);

            const dot = new THREE.Mesh(
                new THREE.SphereGeometry(0.03, 8, 8),
                new THREE.MeshStandardMaterial({ color: phaseLabels[i], emissive: phaseLabels[i], emissiveIntensity: 0.6 })
            );
            dot.position.set(0, 1.38, -0.15 + i * 0.15);
            this.motorGroup.add(dot);
        }

        // === MOUNTING FEET ===
        for (let s = -1; s <= 1; s += 2) {
            const foot = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.5), footMat);
            foot.position.set(0, -1.0, s * 0.7);
            foot.castShadow = true;
            this.motorGroup.add(foot);
            for (let j = -1; j <= 1; j += 2) {
                const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.15, 8), shaftMat);
                bolt.position.set(j * 0.4, -0.95, s * 0.7);
                this.motorGroup.add(bolt);
            }
        }

        // === NAME PLATE ===
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.4, 0.02), plateMat);
        plate.position.set(0, 0, 1.02);
        this.motorGroup.add(plate);

        for (let i = 0; i < 4; i++) {
            const line = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.015, 0.005), accentMat);
            line.position.set(0, 0.12 - i * 0.08, 1.035);
            this.motorGroup.add(line);
        }

        // BLDC label accent
        const labelRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.01, 8, 32), accentMat);
        labelRing.rotation.y = Math.PI / 2;
        labelRing.position.x = 0;
        this.motorGroup.add(labelRing);

        // === SPARK / GLOW PARTICLES ===
        this.sparkGeometry = new THREE.BufferGeometry();
        const sPos = new Float32Array(30 * 3);
        const sCol = new Float32Array(30 * 3);
        for (let i = 0; i < 30; i++) {
            sPos[i * 3] = 0; sPos[i * 3 + 1] = 0; sPos[i * 3 + 2] = 0;
            sCol[i * 3] = 0; sCol[i * 3 + 1] = 0.83; sCol[i * 3 + 2] = 1.0;
        }
        this.sparkGeometry.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        this.sparkGeometry.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));

        this.sparkPoints = new THREE.Points(this.sparkGeometry, new THREE.PointsMaterial({
            size: 0.05, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending
        }));
        this.motorGroup.add(this.sparkPoints);
    }

    update(motorState, dt) {
        if (!this.rotorGroup) return;
        this.rotorGroup.rotation.x = motorState.theta || 0;

        const intensity = Math.min(Math.abs(motorState.Ia || 0) / 3, 1);
        this.sparkPoints.material.opacity = intensity * 0.6;

        if (intensity > 0.05) {
            const p = this.sparkGeometry.attributes.position.array;
            for (let i = 0; i < 30; i++) {
                const l = Math.random();
                p[i * 3] = (Math.random() - 0.5) * 2.5;
                p[i * 3 + 1] = (Math.random() - 0.5) * 0.4 * l + 1.1;
                p[i * 3 + 2] = (Math.random() - 0.5) * 0.4 * l;
            }
            this.sparkGeometry.attributes.position.needsUpdate = true;
        }

        if (this.accentLight) this.accentLight.intensity = 0.6 + intensity * 0.8;
    }

    render() {
        if (this.controls) this.controls.update();
        if (this.renderer) this.renderer.render(this.scene, this.camera);
    }

    setView(view) {
        const positions = {
            front: { x: 5, y: 0.5, z: 0 }, side: { x: 0, y: 0.5, z: 5 },
            top: { x: 0, y: 6, z: 0.01 }, iso: { x: 4, y: 3, z: 5 }
        };
        const pos = positions[view] || positions.iso;
        const start = { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z };
        const t0 = Date.now();

        const anim = () => {
            const t = Math.min((Date.now() - t0) / 600, 1);
            const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            this.camera.position.set(
                start.x + (pos.x - start.x) * e,
                start.y + (pos.y - start.y) * e,
                start.z + (pos.z - start.z) * e
            );
            this.controls.target.set(0, 0, 0);
            if (t < 1) requestAnimationFrame(anim);
        };
        anim();
    }

    onResize() {
        const c = this.canvas.parentElement;
        const w = c.clientWidth, h = c.clientHeight;
        if (w > 0 && h > 0) {
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(w, h);
        }
    }

    dispose() { this.renderer.dispose(); }
}

window.Motor3DView = Motor3DView;
