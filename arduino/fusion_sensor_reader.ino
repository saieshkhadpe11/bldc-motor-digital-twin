/*
 * ============================================================
 * Fusion V1.0 EVM — BLDC Motor Sensor Reader
 * ============================================================
 * 
 * Board: Fusion V1.0 (ATmega328PB MCU side)
 * Motor: Brushless BLDC NEMA17, 24V, 4000 RPM
 * 
 * SENSORS:
 *   1. LM35D  — Analog temperature sensor  → MCU ADC0 (A0)
 *   2. ADXL335 — 3-axis accelerometer       → MCU ADC1(X), ADC2(Y), ADC3(Z)
 *   3. Motor Encoder — Light blocking       → MCU Digital Pin 2 (INT0)
 *   4. Hall Sensors (from BLDC motor)       → MCU Digital Pins 5, 6, 7
 * 
 * DATA FLOW:
 *   MCU reads all sensors → Sends to FPGA via J02 header (16 I/O lines)
 *   FPGA pre-processes → Sends UART to PC
 * 
 * MCU-to-FPGA PROTOCOL (via J02 header digital lines):
 *   MCU sends packed data bytes to FPGA using parallel I/O
 *   FPGA reads, applies filtering, calculates RPM, and transmits via UART
 * 
 * For DEMO/TESTING (without FPGA preprocessing):
 *   MCU sends data directly via its own Serial (USB) port
 * 
 * DATA FORMAT (sent via Serial at 115200 baud):
 *   $RPM:1500,TMP:45.2,VX:0.12,VY:-0.03,VZ:1.01,RMS:1.02,ENC:12500,HLS:5,STS:1$\n
 * 
 * Author: Digital Twin System
 * Date: 2026
 * ============================================================
 */

// ============================================================
// PIN DEFINITIONS
// ============================================================

// Analog Sensor Pins (MCU ADC)
#define PIN_TEMP      A0    // LM35D temperature sensor
#define PIN_ACCEL_X   A1    // ADXL335 X-axis
#define PIN_ACCEL_Y   A2    // ADXL335 Y-axis
#define PIN_ACCEL_Z   A3    // ADXL335 Z-axis

// Digital Sensor Pins
#define PIN_ENCODER   2     // Encoder (INT0 for interrupt)
#define PIN_HALL_A    5     // Hall sensor A
#define PIN_HALL_B    6     // Hall sensor B
#define PIN_HALL_C    7     // Hall sensor C

// MCU-to-FPGA Communication Pins (J02 Header)
// Using 8 data lines + 2 control lines for parallel transfer
#define FP_D0         8     // PB0 → FP_UC_15
#define FP_D1         9     // PB1 → FP_UC_14
#define FP_D2         10    // PB2 → FP_UC_13
#define FP_D3         11    // PB3 → FP_UC_12
#define FP_D4         12    // PB4 → FP_UC_11
#define FP_D5         13    // PB5 → FP_UC_10
#define FP_CLK        3     // PD3 → FP_UC_02 (clock/strobe)
#define FP_RDY        4     // PD4 → FP_UC_03 (ready signal)

// Status LED
#define LED_STATUS    4     // On-board LED (PD4/L5 on Fusion)

// ============================================================
// CONSTANTS
// ============================================================

#define SERIAL_BAUD       115200
#define SAMPLE_INTERVAL   20      // ms between sensor reads (50 Hz)
#define SEND_INTERVAL     50      // ms between data transmissions (20 Hz)
#define ENCODER_PPR       20      // Pulses per revolution (adjust for your encoder)
#define RPM_CALC_WINDOW   200     // ms window for RPM calculation

// LM35D: 10mV/°C, with 10-bit ADC and 5V ref: temp = (ADC * 500.0) / 1024.0
#define LM35_SCALE        (500.0 / 1024.0)

// ADXL335: 0g = 1.5V (VCC/2), sensitivity = 300mV/g
// With 10-bit ADC and 5V ref: g = (ADC - 512) * (5.0/1024.0) / 0.3
#define ACCEL_ZERO_G      512     // ADC value at 0g (VCC/2)
#define ACCEL_SENSITIVITY  0.06   // ADC counts per mg (approx)
#define ACCEL_SCALE       (5.0 / 1024.0 / 0.3)

// ============================================================
// GLOBAL VARIABLES
// ============================================================

// Encoder
volatile unsigned long encoderPulseCount = 0;
volatile unsigned long lastEncoderPulseTime = 0;
unsigned long lastRPMCalcTime = 0;
unsigned long lastPulseSnapshot = 0;
float currentRPM = 0;

// Sensor readings
float temperature = 0;
float accelX = 0, accelY = 0, accelZ = 0;
float vibrationRMS = 0;
uint8_t hallState = 0;

// Moving average filter for temperature (reduce noise)
#define TEMP_AVG_SIZE 10
float tempBuffer[TEMP_AVG_SIZE];
int tempBufferIdx = 0;
bool tempBufferFull = false;

// Moving average for accelerometer
#define ACCEL_AVG_SIZE 5
float accelXBuf[ACCEL_AVG_SIZE], accelYBuf[ACCEL_AVG_SIZE], accelZBuf[ACCEL_AVG_SIZE];
int accelBufIdx = 0;

// Timing
unsigned long lastSampleTime = 0;
unsigned long lastSendTime = 0;

// Motor state
bool motorRunning = false;

// ============================================================
// SETUP
// ============================================================

void setup() {
    // Initialize Serial
    Serial.begin(SERIAL_BAUD);
    
    // Configure analog pins
    pinMode(PIN_TEMP, INPUT);
    pinMode(PIN_ACCEL_X, INPUT);
    pinMode(PIN_ACCEL_Y, INPUT);
    pinMode(PIN_ACCEL_Z, INPUT);
    
    // Configure digital pins
    pinMode(PIN_ENCODER, INPUT_PULLUP);
    pinMode(PIN_HALL_A, INPUT_PULLUP);
    pinMode(PIN_HALL_B, INPUT_PULLUP);
    pinMode(PIN_HALL_C, INPUT_PULLUP);
    
    // Configure FPGA communication pins as OUTPUT
    pinMode(FP_D0, OUTPUT);
    pinMode(FP_D1, OUTPUT);
    pinMode(FP_D2, OUTPUT);
    pinMode(FP_D3, OUTPUT);
    pinMode(FP_D4, OUTPUT);
    pinMode(FP_D5, OUTPUT);
    pinMode(FP_CLK, OUTPUT);
    pinMode(FP_RDY, OUTPUT);
    
    digitalWrite(FP_CLK, LOW);
    digitalWrite(FP_RDY, LOW);
    
    // Attach encoder interrupt
    attachInterrupt(digitalPinToInterrupt(PIN_ENCODER), encoderISR, RISING);
    
    // Initialize buffers
    for (int i = 0; i < TEMP_AVG_SIZE; i++) tempBuffer[i] = 0;
    for (int i = 0; i < ACCEL_AVG_SIZE; i++) {
        accelXBuf[i] = 0;
        accelYBuf[i] = 0;
        accelZBuf[i] = 0;
    }
    
    // Set ADC reference to DEFAULT (5V)
    analogReference(DEFAULT);
    
    // Startup message
    Serial.println("$SYS:FUSION_BLDC_TWIN_V1.0$");
    
    delay(100);
}

// ============================================================
// MAIN LOOP
// ============================================================

void loop() {
    unsigned long currentTime = millis();
    
    // --- Read sensors at SAMPLE_INTERVAL ---
    if (currentTime - lastSampleTime >= SAMPLE_INTERVAL) {
        lastSampleTime = currentTime;
        readSensors();
    }
    
    // --- Calculate RPM at RPM_CALC_WINDOW ---
    if (currentTime - lastRPMCalcTime >= RPM_CALC_WINDOW) {
        calculateRPM(currentTime);
        lastRPMCalcTime = currentTime;
    }
    
    // --- Send data to FPGA and Serial at SEND_INTERVAL ---
    if (currentTime - lastSendTime >= SEND_INTERVAL) {
        lastSendTime = currentTime;
        
        // Send raw data to FPGA for preprocessing
        sendDataToFPGA();
        
        // Also send processed data via Serial for digital twin
        sendSerialData();
    }
}

// ============================================================
// SENSOR READING
// ============================================================

void readSensors() {
    // --- Temperature (LM35D) ---
    int tempRaw = analogRead(PIN_TEMP);
    float tempReading = tempRaw * LM35_SCALE;
    
    // Moving average filter
    tempBuffer[tempBufferIdx] = tempReading;
    tempBufferIdx = (tempBufferIdx + 1) % TEMP_AVG_SIZE;
    if (tempBufferIdx == 0) tempBufferFull = true;
    
    int count = tempBufferFull ? TEMP_AVG_SIZE : tempBufferIdx;
    float sum = 0;
    for (int i = 0; i < count; i++) sum += tempBuffer[i];
    temperature = sum / count;
    
    // --- Accelerometer (ADXL335) ---
    int axRaw = analogRead(PIN_ACCEL_X);
    int ayRaw = analogRead(PIN_ACCEL_Y);
    int azRaw = analogRead(PIN_ACCEL_Z);
    
    // Convert to g-force
    float ax = (axRaw - ACCEL_ZERO_G) * ACCEL_SCALE;
    float ay = (ayRaw - ACCEL_ZERO_G) * ACCEL_SCALE;
    float az = (azRaw - ACCEL_ZERO_G) * ACCEL_SCALE;
    
    // Moving average filter
    accelXBuf[accelBufIdx] = ax;
    accelYBuf[accelBufIdx] = ay;
    accelZBuf[accelBufIdx] = az;
    accelBufIdx = (accelBufIdx + 1) % ACCEL_AVG_SIZE;
    
    accelX = 0; accelY = 0; accelZ = 0;
    for (int i = 0; i < ACCEL_AVG_SIZE; i++) {
        accelX += accelXBuf[i];
        accelY += accelYBuf[i];
        accelZ += accelZBuf[i];
    }
    accelX /= ACCEL_AVG_SIZE;
    accelY /= ACCEL_AVG_SIZE;
    accelZ /= ACCEL_AVG_SIZE;
    
    // Calculate vibration RMS magnitude (excluding gravity on Z)
    float vx = accelX;
    float vy = accelY;
    float vz = accelZ - 1.0; // Remove 1g gravity from Z
    vibrationRMS = sqrt(vx * vx + vy * vy + vz * vz);
    
    // --- Hall Sensors ---
    uint8_t ha = digitalRead(PIN_HALL_A);
    uint8_t hb = digitalRead(PIN_HALL_B);
    uint8_t hc = digitalRead(PIN_HALL_C);
    hallState = (ha << 2) | (hb << 1) | hc;
    
    // Determine if motor is running
    motorRunning = (currentRPM > 10);
}

// ============================================================
// RPM CALCULATION
// ============================================================

void calculateRPM(unsigned long currentTime) {
    unsigned long pulses;
    
    // Safely read encoder count
    noInterrupts();
    pulses = encoderPulseCount - lastPulseSnapshot;
    lastPulseSnapshot = encoderPulseCount;
    interrupts();
    
    // RPM = (pulses / PPR) * (60000 / elapsed_ms)
    float elapsed = currentTime - lastRPMCalcTime;
    if (elapsed > 0) {
        currentRPM = (pulses * 60000.0) / (ENCODER_PPR * elapsed);
    }
}

// ============================================================
// ENCODER INTERRUPT
// ============================================================

void encoderISR() {
    encoderPulseCount++;
    lastEncoderPulseTime = micros();
}

// ============================================================
// FPGA COMMUNICATION (Parallel via J02 Header)
// ============================================================

/*
 * Protocol: Send data bytes to FPGA via 6 data lines + clock + ready
 * 
 * Frame format sent to FPGA:
 *   Byte 0: Frame header (0xAA)
 *   Byte 1: Sensor ID (0x01=temp, 0x02=accel, 0x03=encoder, 0x04=hall)
 *   Byte 2-3: Data (16-bit value, split across two 6-bit transfers)
 *   Byte 4: Checksum (XOR of bytes 0-3)
 *
 * The FPGA will:
 *   - Apply moving average filter on vibration data
 *   - Calculate RPM from encoder delta
 *   - Compute vibration RMS
 *   - Detect anomalies (over-temp, excess vibration)
 *   - Pack processed data into UART frame and transmit to PC
 */

void sendByteToFPGA(uint8_t data) {
    // Send lower 6 bits
    digitalWrite(FP_D0, (data >> 0) & 1);
    digitalWrite(FP_D1, (data >> 1) & 1);
    digitalWrite(FP_D2, (data >> 2) & 1);
    digitalWrite(FP_D3, (data >> 3) & 1);
    digitalWrite(FP_D4, (data >> 4) & 1);
    digitalWrite(FP_D5, (data >> 5) & 1);
    
    // Clock pulse
    delayMicroseconds(2);
    digitalWrite(FP_CLK, HIGH);
    delayMicroseconds(5);
    digitalWrite(FP_CLK, LOW);
    delayMicroseconds(2);
}

void sendDataToFPGA() {
    // Signal FPGA that data is ready
    digitalWrite(FP_RDY, HIGH);
    delayMicroseconds(10);
    
    // Send temperature (scaled to 0-1023)
    uint16_t tempScaled = (uint16_t)(temperature * 10); // 0.1°C resolution
    sendByteToFPGA(0xAA);          // Header
    sendByteToFPGA(0x01);          // Sensor ID: Temperature
    sendByteToFPGA(tempScaled >> 8);
    sendByteToFPGA(tempScaled & 0xFF);
    
    // Send accelerometer X
    int16_t axScaled = (int16_t)(accelX * 1000); // mg resolution
    sendByteToFPGA(0x02);          // Sensor ID: Accel X
    sendByteToFPGA(axScaled >> 8);
    sendByteToFPGA(axScaled & 0xFF);
    
    // Send accelerometer Y
    int16_t ayScaled = (int16_t)(accelY * 1000);
    sendByteToFPGA(0x03);          // Sensor ID: Accel Y
    sendByteToFPGA(ayScaled >> 8);
    sendByteToFPGA(ayScaled & 0xFF);
    
    // Send accelerometer Z
    int16_t azScaled = (int16_t)(accelZ * 1000);
    sendByteToFPGA(0x04);          // Sensor ID: Accel Z
    sendByteToFPGA(azScaled >> 8);
    sendByteToFPGA(azScaled & 0xFF);
    
    // Send encoder pulse count (for RPM calculation)
    uint16_t rpmScaled = (uint16_t)(currentRPM);
    sendByteToFPGA(0x05);          // Sensor ID: RPM
    sendByteToFPGA(rpmScaled >> 8);
    sendByteToFPGA(rpmScaled & 0xFF);
    
    // Send hall state
    sendByteToFPGA(0x06);          // Sensor ID: Hall
    sendByteToFPGA(hallState);
    
    // End frame
    sendByteToFPGA(0x55);          // Footer
    
    digitalWrite(FP_RDY, LOW);
}

// ============================================================
// SERIAL DATA TRANSMISSION (to PC via USB)
// ============================================================

/*
 * Data Format:
 * $RPM:1500,TMP:45.2,VX:0.12,VY:-0.03,VZ:1.01,RMS:1.02,ENC:12500,HLS:5,STS:1$\n
 *
 * Fields:
 *   RPM - Motor speed (revolutions per minute)
 *   TMP - Temperature in °C
 *   VX  - Vibration X-axis (g-force)
 *   VY  - Vibration Y-axis (g-force)
 *   VZ  - Vibration Z-axis (g-force)
 *   RMS - Vibration RMS magnitude (g)
 *   ENC - Total encoder pulse count
 *   HLS - Hall sensor state (3-bit: CBA)
 *   STS - Motor status (0=stopped, 1=running, 2=warning, 3=fault)
 */

void sendSerialData() {
    // Determine motor status
    uint8_t status = 0; // stopped
    if (motorRunning) status = 1; // running
    if (temperature > 70) status = 2; // warning (over temp)
    if (vibrationRMS > 2.5) status = 2; // warning (excess vibration)
    if (temperature > 90 || vibrationRMS > 4.0) status = 3; // fault
    
    // Build and send data frame
    Serial.print("$RPM:");
    Serial.print(currentRPM, 1);
    Serial.print(",TMP:");
    Serial.print(temperature, 1);
    Serial.print(",VX:");
    Serial.print(accelX, 3);
    Serial.print(",VY:");
    Serial.print(accelY, 3);
    Serial.print(",VZ:");
    Serial.print(accelZ, 3);
    Serial.print(",RMS:");
    Serial.print(vibrationRMS, 3);
    Serial.print(",ENC:");
    Serial.print(encoderPulseCount);
    Serial.print(",HLS:");
    Serial.print(hallState);
    Serial.print(",STS:");
    Serial.print(status);
    Serial.println("$");
}
