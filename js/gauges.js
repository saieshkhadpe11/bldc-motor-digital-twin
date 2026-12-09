/**
 * Arc Gauge Renderer
 * Renders beautiful arc gauges on canvas elements
 */

class GaugeRenderer {
    constructor() {
        this.gauges = {};
    }

    /**
     * Register a gauge
     */
    register(id, canvas, config) {
        this.gauges[id] = {
            canvas,
            ctx: canvas.getContext('2d'),
            config: {
                min: 0,
                max: 100,
                value: 0,
                targetValue: 0,
                color: '#00d4ff',
                bgColor: '#1e2940',
                label: '',
                ...config
            },
            animValue: 0,
        };
    }

    /**
     * Update gauge value
     */
    setValue(id, value) {
        if (!this.gauges[id]) return;
        this.gauges[id].config.targetValue = value;
    }

    /**
     * Render all gauges
     */
    renderAll() {
        for (const id in this.gauges) {
            this.renderGauge(this.gauges[id]);
        }
    }

    /**
     * Render a single arc gauge
     */
    renderGauge(gauge) {
        const { canvas, ctx, config } = gauge;
        const dpr = window.devicePixelRatio || 1;

        // Set canvas internal size for HiDPI
        const displayWidth = canvas.clientWidth;
        const displayHeight = canvas.clientHeight;
        canvas.width = displayWidth * dpr;
        canvas.height = displayHeight * dpr;
        ctx.scale(dpr, dpr);

        // Smooth animation
        gauge.animValue += (config.targetValue - gauge.animValue) * 0.12;

        const w = displayWidth;
        const h = displayHeight;
        const cx = w / 2;
        const cy = h * 0.82;
        const radius = Math.min(w, h) * 0.65;
        const lineWidth = 6;

        // Arc angles
        const startAngle = Math.PI * 1.15;
        const endAngle = Math.PI * -0.15;
        const totalAngle = Math.PI * 1.3;

        // Normalize value
        const normalized = Math.max(0, Math.min(1,
            (gauge.animValue - config.min) / (config.max - config.min)
        ));

        ctx.clearRect(0, 0, w, h);

        // Background arc
        ctx.beginPath();
        ctx.arc(cx, cy, radius, startAngle, endAngle, true);
        ctx.strokeStyle = config.bgColor;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Value arc
        if (normalized > 0.001) {
            const valueEndAngle = startAngle - totalAngle * normalized;

            // Gradient
            const gradient = ctx.createLinearGradient(
                cx - radius, cy, cx + radius, cy
            );
            gradient.addColorStop(0, config.color + '60');
            gradient.addColorStop(0.5, config.color);
            gradient.addColorStop(1, config.color);

            ctx.beginPath();
            ctx.arc(cx, cy, radius, startAngle, valueEndAngle, true);
            ctx.strokeStyle = gradient;
            ctx.lineWidth = lineWidth;
            ctx.lineCap = 'round';
            ctx.stroke();

            // Glow effect
            ctx.beginPath();
            ctx.arc(cx, cy, radius, startAngle, valueEndAngle, true);
            ctx.strokeStyle = config.color + '30';
            ctx.lineWidth = lineWidth + 6;
            ctx.lineCap = 'round';
            ctx.stroke();

            // Dot at end of arc
            const dotAngle = valueEndAngle;
            const dotX = cx + Math.cos(dotAngle) * radius;
            const dotY = cy + Math.sin(dotAngle) * radius;

            ctx.beginPath();
            ctx.arc(dotX, dotY, 3, 0, Math.PI * 2);
            ctx.fillStyle = config.color;
            ctx.fill();

            // Dot glow
            ctx.beginPath();
            ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
            ctx.fillStyle = config.color + '40';
            ctx.fill();
        }

        // Tick marks
        const ticks = 10;
        for (let i = 0; i <= ticks; i++) {
            const tickAngle = startAngle - (totalAngle * i / ticks);
            const innerR = radius - lineWidth / 2 - 4;
            const outerR = radius - lineWidth / 2 - (i % 5 === 0 ? 10 : 7);

            ctx.beginPath();
            ctx.moveTo(
                cx + Math.cos(tickAngle) * innerR,
                cy + Math.sin(tickAngle) * innerR
            );
            ctx.lineTo(
                cx + Math.cos(tickAngle) * outerR,
                cy + Math.sin(tickAngle) * outerR
            );
            ctx.strokeStyle = i % 5 === 0 ? '#5a6478' : '#2a3444';
            ctx.lineWidth = i % 5 === 0 ? 1.5 : 1;
            ctx.stroke();
        }
    }
}

window.GaugeRenderer = GaugeRenderer;
