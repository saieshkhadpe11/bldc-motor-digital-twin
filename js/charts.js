/**
 * Real-Time Telemetry Charts for BLDC Motor Digital Twin
 * Uses Chart.js for streaming time-series data
 */

class TelemetryCharts {
    constructor() {
        this.charts = {};
        this.maxDataPoints = 200;
        this.timeLabels = [];

        for (let i = 0; i < this.maxDataPoints; i++) {
            this.timeLabels.push('');
        }

        this.initCharts();
    }

    getChartConfig(label, color, yAxisLabel, extraDatasets) {
        const colorRGB = this.hexToRgb(color);
        const datasets = [{
            label: label,
            data: new Array(this.maxDataPoints).fill(0),
            borderColor: color,
            backgroundColor: `rgba(${colorRGB.r}, ${colorRGB.g}, ${colorRGB.b}, 0.1)`,
            borderWidth: 1.5,
            pointRadius: 0,
            fill: true,
            tension: 0.3,
        }];

        // Add extra datasets for multi-line charts (e.g., vibration XYZ)
        if (extraDatasets) {
            extraDatasets.forEach(ds => {
                const dsRGB = this.hexToRgb(ds.color);
                datasets.push({
                    label: ds.label,
                    data: new Array(this.maxDataPoints).fill(0),
                    borderColor: ds.color,
                    backgroundColor: `rgba(${dsRGB.r}, ${dsRGB.g}, ${dsRGB.b}, 0.05)`,
                    borderWidth: 1,
                    pointRadius: 0,
                    fill: false,
                    tension: 0.3,
                });
            });
        }

        return {
            type: 'line',
            data: {
                labels: [...this.timeLabels],
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                    legend: {
                        display: extraDatasets ? true : false,
                        position: 'top',
                        labels: {
                            boxWidth: 8,
                            boxHeight: 2,
                            padding: 6,
                            font: { size: 8, family: "'JetBrains Mono', monospace" },
                            color: '#5a6478',
                        }
                    },
                    tooltip: { enabled: false },
                },
                scales: {
                    x: { display: false },
                    y: {
                        position: 'right',
                        grid: {
                            color: 'rgba(30, 41, 64, 0.6)',
                            drawBorder: false,
                        },
                        ticks: {
                            color: '#5a6478',
                            font: { family: "'JetBrains Mono', monospace", size: 9 },
                            maxTicksLimit: 4,
                            padding: 4,
                        },
                        border: { display: false },
                        beginAtZero: true,
                    }
                },
                layout: {
                    padding: { top: 4, right: 4, bottom: 0, left: 4 },
                },
            }
        };
    }

    initCharts() {
        // Speed chart
        const speedCanvas = document.getElementById('chart-speed');
        if (speedCanvas) {
            this.charts.speed = new Chart(speedCanvas, this.getChartConfig(
                'Speed', '#00d4ff', 'RPM'
            ));
        }

        // Temperature chart
        const tempCanvas = document.getElementById('chart-temperature');
        if (tempCanvas) {
            this.charts.temperature = new Chart(tempCanvas, this.getChartConfig(
                'Temperature', '#ff9100', '°C'
            ));
        }

        // Vibration XYZ chart (3 lines)
        const vibCanvas = document.getElementById('chart-vibration');
        if (vibCanvas) {
            this.charts.vibration = new Chart(vibCanvas, this.getChartConfig(
                'X', '#ff4444', 'g', [
                    { label: 'Y', color: '#44ff44' },
                    { label: 'Z', color: '#4488ff' },
                ]
            ));
        }

        // Vibration RMS chart
        const vibRmsCanvas = document.getElementById('chart-vib-rms');
        if (vibRmsCanvas) {
            this.charts.vibRms = new Chart(vibRmsCanvas, this.getChartConfig(
                'RMS', '#ff3d71', 'g'
            ));
        }
    }

    /**
     * Push new data point to all charts
     */
    pushData(data) {
        const pushToChart = (chart, datasetIdx, value) => {
            if (!chart) return;
            const dataset = chart.data.datasets[datasetIdx];
            if (!dataset) return;
            dataset.data.push(value);
            if (dataset.data.length > this.maxDataPoints) {
                dataset.data.shift();
            }
            // Only update labels for first dataset
            if (datasetIdx === 0) {
                chart.data.labels.push('');
                if (chart.data.labels.length > this.maxDataPoints) {
                    chart.data.labels.shift();
                }
            }
        };

        pushToChart(this.charts.speed, 0, data.rpm);
        pushToChart(this.charts.temperature, 0, data.temperature);
        
        // Vibration XYZ
        pushToChart(this.charts.vibration, 0, data.vib_x);
        pushToChart(this.charts.vibration, 1, data.vib_y);
        pushToChart(this.charts.vibration, 2, data.vib_z);
        
        // Vibration RMS
        pushToChart(this.charts.vibRms, 0, data.vib_rms);
    }

    update() {
        for (const key in this.charts) {
            if (this.charts[key]) {
                this.charts[key].update('none');
            }
        }
    }

    reset() {
        for (const key in this.charts) {
            if (this.charts[key]) {
                this.charts[key].data.datasets.forEach(ds => {
                    ds.data = new Array(this.maxDataPoints).fill(0);
                });
                this.charts[key].data.labels = [...this.timeLabels];
                this.charts[key].update('none');
            }
        }
    }

    hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : { r: 0, g: 0, b: 0 };
    }
}

window.TelemetryCharts = TelemetryCharts;
