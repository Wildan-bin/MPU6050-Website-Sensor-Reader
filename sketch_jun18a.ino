#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>  // For HTTP POST
#include <WebSocketsServer.h>

// ============ KONFIGURASI WIFI ============
// const char* ssid = "POCOM4Pro";
// const char* password = "ameen123";

// const char* ssid = "Lab. Pemrograman";
// const char* password = "helloworld";

const char* ssid = "fh_3f2b30";
const char* password = "wlanc0d4cf";

// ============ KONFIGURASI BACKEND SERVER ============
// Ganti dengan IP address server backend Anda (Node.js/Python/dll)
// const char* backendHost = "10.69.3.207";
// const char* backendHost = "210.210.10.203";
const char* backendHost = "192.168.1.9";
const int backendPort = 3000;                // <-- GANTI JIKA PERLU  
const String backendEndpoint = "/api/data";  // Endpoint untuk menerima data

// ============ WEBSOCKET ============
WebSocketsServer webSocket = WebSocketsServer(81);  // Port 81 untuk dashboard

// ============ INISIALISASI ============
Adafruit_MPU6050 mpu;

// ============ VARIABEL DATA ============
float accelX, accelY, accelZ;
float gyroX, gyroY, gyroZ;
float temperature;
float roll, pitch;
float accelX_filtered = 0, accelY_filtered = 0, accelZ_filtered = 0;
float gyroX_filtered = 0, gyroY_filtered = 0, gyroZ_filtered = 0;

// ============ VARIABEL TIMING ============
unsigned long lastSendTime = 0;
const unsigned long sendInterval = 100;        // Kirim ke WebSocket setiap 100ms
int dataCount = 0;
bool wsConnected = false;

// ============ SETUP ============
void setup() {
  Serial.begin(115200);
  Wire.begin();

  WiFi.setSleepMode(WIFI_NONE_SLEEP);  // ✅ Prevents WiFi from sleeping
   webSocket.enableHeartbeat(10000, 3000, 10);  
  
  Serial.println();
  Serial.println("========================================");
  Serial.println("   MPU6050 + WebSocket + SQLite Backend");
  Serial.println("========================================");
  
  // 1. Inisialisasi MPU6050
  initMPU6050();
  
  // 2. Koneksi WiFi
  connectToWiFi();
  
  // 3. Inisialisasi WebSocket Server
  initWebSocket();
  
  Serial.println("========================================");
  Serial.println("✅ SISTEM SIAP!");
  Serial.print("📡 WebSocket: ws://");
  Serial.print(WiFi.localIP());
  Serial.println(":81");
  Serial.println("========================================");
}

// ============ LOOP ============
void loop() {
  unsigned long currentTime = millis();
  
  // 1. Baca sensor (setiap loop)
  readSensorData();
  
  // 2. Kirim data ke WebSocket (setiap 100ms) - untuk dashboard real-time
  if (currentTime - lastSendTime >= sendInterval) {
    lastSendTime = currentTime;
    sendDataToWebSocket();
  }
  
  // 5. WebSocket loop (MUST RUN EVERY CYCLE)
  webSocket.loop();
  
  // 6. Tampilkan data di Serial setiap 5 detik
  static unsigned long lastPrintTime = 0;
  if (currentTime - lastPrintTime >= 5000) {
    lastPrintTime = currentTime;
    printDataToSerial();
  }
}

// ============ FUNGSI MPU6050 ============
void initMPU6050() {
  Serial.println("\n📡 Inisialisasi MPU6050...");
  
  if (!mpu.begin()) {
    Serial.println("❌ Gagal menemukan sensor MPU6050!");
    Serial.println("Periksa koneksi kabel:");
    Serial.println("VCC -> 3.3V | GND -> GND | SCL -> D1 (GPIO5) | SDA -> D2 (GPIO4)");
    while (1) delay(10);
  }
  
  Serial.println("✅ Sensor MPU6050 terdeteksi!");
  mpu.setAccelerometerRange(MPU6050_RANGE_2_G);
  mpu.setGyroRange(MPU6050_RANGE_250_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  Serial.println("✅ MPU6050 siap!");
}

void readSensorData() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  
  // Data mentah
  accelX = a.acceleration.x;
  accelY = a.acceleration.y;
  accelZ = a.acceleration.z;
  gyroX = g.gyro.x;
  gyroY = g.gyro.y;
  gyroZ = g.gyro.z;
  temperature = temp.temperature;
  
  // Low-pass filter
  float alpha = 0.3;
  accelX_filtered = alpha * accelX + (1 - alpha) * accelX_filtered;
  accelY_filtered = alpha * accelY + (1 - alpha) * accelY_filtered;
  accelZ_filtered = alpha * accelZ + (1 - alpha) * accelZ_filtered;
  gyroX_filtered = alpha * gyroX + (1 - alpha) * gyroX_filtered;
  gyroY_filtered = alpha * gyroY + (1 - alpha) * gyroY_filtered;
  gyroZ_filtered = alpha * gyroZ + (1 - alpha) * gyroZ_filtered;
  
  // Orientasi
  roll = atan2(accelY_filtered, accelZ_filtered) * 180 / PI;
  pitch = atan2(-accelX_filtered, sqrt(accelY_filtered * accelY_filtered + accelZ_filtered * accelZ_filtered)) * 180 / PI;
}

// ============ FUNGSI WIFI ============
void connectToWiFi() {
  Serial.print("\n📡 Menghubungkan ke WiFi: ");
  Serial.println(ssid);
  
  WiFi.begin(ssid, password);
  
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✅ WiFi Terhubung!");
    Serial.print("📡 IP Address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\n❌ Gagal koneksi WiFi!");
  }
}

// ============ FUNGSI WEBSOCKET ============
void initWebSocket() {
  Serial.println("\n🔌 Inisialisasi WebSocket Server...");
  webSocket.begin();
  webSocket.onEvent(webSocketEvent);
  Serial.println("✅ WebSocket Server siap di port 81!");
}

void webSocketEvent(uint8_t num, WStype_t type, uint8_t * payload, size_t length) {
  switch(type) {
    case WStype_DISCONNECTED:
      wsConnected = false;
      Serial.printf("[%u] Client terputus!\n", num);
      break;
      
    case WStype_CONNECTED:
      wsConnected = true;
      Serial.printf("[%u] Client terhubung!\n", num);
      webSocket.sendTXT(num, "{\"status\":\"connected\"}");
      break;
      
    case WStype_TEXT:
      String msg = String((char*)payload);
      Serial.printf("[%u] Pesan: %s\n", num, msg.c_str());
      
      if (msg == "start") {
        webSocket.sendTXT(num, "{\"status\":\"started\"}");
        Serial.println("▶️ Website memulai pembacaan");
      } else if (msg == "stop") {
        webSocket.sendTXT(num, "{\"status\":\"stopped\"}");
        Serial.println("⏹️ Website menghentikan pembacaan");
      }
      break;
  }
}

void sendDataToWebSocket() {
  if (!wsConnected) return;
  
  dataCount++;
  
  String jsonData = "{";
  jsonData += "\"data_count\":" + String(dataCount) + ",";
  jsonData += "\"timestamp\":" + String(millis()) + ",";
  jsonData += "\"accel\":{\"x\":" + String(accelX_filtered, 2) + 
              ",\"y\":" + String(accelY_filtered, 2) + 
              ",\"z\":" + String(accelZ_filtered, 2) + "},";
  jsonData += "\"gyro\":{\"x\":" + String(gyroX_filtered, 2) + 
              ",\"y\":" + String(gyroY_filtered, 2) + 
              ",\"z\":" + String(gyroZ_filtered, 2) + "},";
  jsonData += "\"temperature\":" + String(temperature, 1) + ",";
  jsonData += "\"roll\":" + String(roll, 1) + ",";
  jsonData += "\"pitch\":" + String(pitch, 1);
  jsonData += "}";
  
  webSocket.broadcastTXT(jsonData);
}

// ============ FUNGSI TAMPIL DATA ============
void printDataToSerial() {
  Serial.println("\n--- DATA SENSOR ---");
  Serial.printf("📊 Accel: X=%.2f  Y=%.2f  Z=%.2f m/s²\n", 
                accelX_filtered, accelY_filtered, accelZ_filtered);
  Serial.printf("🔄 Gyro:  X=%.2f  Y=%.2f  Z=%.2f rad/s\n", 
                gyroX_filtered, gyroY_filtered, gyroZ_filtered);
  Serial.printf("🌡️ Temp: %.1f °C\n", temperature);
  Serial.printf("🎯 Roll: %.1f°  Pitch: %.1f°\n", roll, pitch);
  Serial.printf("📦 Data ke-%d | WebSocket: %s | Backend: %s:%d\n", 
                dataCount, 
                wsConnected ? "ON" : "OFF",
                backendHost, backendPort);
  Serial.println("----------------------------------------");
}