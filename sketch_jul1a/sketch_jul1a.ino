/*
 * MPU6050 Sensor - WiFiManager + WebSocket Client + mDNS
 * 
 * Fitur:
 * - WiFiManager: tidak perlu hardcode SSID/Password
 * - WebSocket Client: connect ke backend server
 * - mDNS: temukan server via nama host (gyro-server.local)
 * - Auto reconnect WiFi & WebSocket
 * 
 * Library:
 * - Adafruit MPU6050, Adafruit Unified Sensor
 * - WiFiManager (tzapu)
 * - WebSockets (Markus Sattler)
 * - ArduinoJson, ESP8266mDNS
 */

#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <ESP8266WiFi.h>
#include <ESP8266mDNS.h>
#include <DNSServer.h>
#include <WiFiManager.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

// ============ KONFIGURASI ============
const char* SERVER_NAME = "gyro-server";
const int SERVER_PORT = 3000;

// ============ INISIALISASI ============
Adafruit_MPU6050 mpu;
WebSocketsClient webSocket;
WiFiManager wifiManager;

// ============ VARIABEL DATA ============
float accelX, accelY, accelZ;
float gyroX, gyroY, gyroZ;
float temperature;
float roll, pitch;
float accelX_f = 0, accelY_f = 0, accelZ_f = 0;
float gyroX_f = 0, gyroY_f = 0, gyroZ_f = 0;

// ============ VARIABEL SISTEM ============
unsigned long lastSendTime = 0;
const unsigned long sendInterval = 100;  // 100ms = 10 Hz
unsigned long lastReconnect = 0;
unsigned long lastMdnsCheck = 0;
int dataCount = 0;
bool wsConnected = false;
bool serverResolved = false;
IPAddress serverIP;
char serverHostname[64] = "gyro-server.local";

// ============ SETUP ============
void setup() {
  Serial.begin(115200);
  Wire.begin();
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  
  Serial.println("\n========================================");
  Serial.println("  MPU6050 + WiFiManager + WebSocket");
  Serial.println("========================================");
  
  initMPU6050();
  connectWiFi();
  initMDNS();
  initWebSocket();
  
  Serial.println("========================================");
  Serial.println("✅ SISTEM SIAP!");
  Serial.printf("📡 IP: %s\n", WiFi.localIP().toString().c_str());
  Serial.printf("🔌 Server: %s\n", serverHostname);
  Serial.println("========================================");
}

// ============ LOOP ============
void loop() {
  unsigned long now = millis();
  
  readSensorData();
  
  if (now - lastSendTime >= sendInterval) {
    lastSendTime = now;
    sendSensorData();
  }
  
  webSocket.loop();
  
  if (!wsConnected && now - lastReconnect > 30000) {
    lastReconnect = now;
    reconnectWS();
  }
  
  // if (!serverResolved && now - lastMdnsCheck > 120000) {
  //   lastMdnsCheck = now;
  //   resolveServer();
  // }
  
  static unsigned long lastPrint = 0;
  if (now - lastPrint >= 5000) { lastPrint = now; printData(); }
}

// ============ MPU6050 ============
bool mpuOk = false;

void initMPU6050() {
  Serial.print("\n📡 MPU6050...");
  mpuOk = mpu.begin();
  if (!mpuOk) {
    Serial.println(" GAGAL! Pakai dummy data.");
    return;
  }
  Serial.println(" OK");
  mpu.setAccelerometerRange(MPU6050_RANGE_2_G);
  mpu.setGyroRange(MPU6050_RANGE_250_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
}

void readSensorData() {
  if (mpuOk) {
    sensors_event_t a, g, t;
    mpu.getEvent(&a, &g, &t);
    
    accelX = a.acceleration.x; accelY = a.acceleration.y; accelZ = a.acceleration.z;
    gyroX = g.gyro.x; gyroY = g.gyro.y; gyroZ = g.gyro.z;
    temperature = t.temperature;
  } else {
    // Dummy data — bergerak seperti pendulum
    float t = millis() * 0.001;
    accelX = sin(t * 0.5) * 2;
    accelY = cos(t * 0.7) * 1.5;
    accelZ = 9.8 + sin(t * 0.3) * 0.5;
    gyroX = sin(t * 1.1) * 30;
    gyroY = cos(t * 0.9) * 25;
    gyroZ = sin(t * 0.8) * 20;
    temperature = 28.5 + sin(t * 0.1) * 2;
  }
  
  float alpha = 0.3;
  accelX_f = alpha * accelX + (1-alpha) * accelX_f;
  accelY_f = alpha * accelY + (1-alpha) * accelY_f;
  accelZ_f = alpha * accelZ + (1-alpha) * accelZ_f;
  gyroX_f = alpha * gyroX + (1-alpha) * gyroX_f;
  gyroY_f = alpha * gyroY + (1-alpha) * gyroY_f;
  gyroZ_f = alpha * gyroZ + (1-alpha) * gyroZ_f;
  
  roll = atan2(accelY_f, accelZ_f) * 180 / PI;
  pitch = atan2(-accelX_f, sqrt(accelY_f*accelY_f + accelZ_f*accelZ_f)) * 180 / PI;
}

// ============ WIFIMANAGER ============
void connectWiFi() {
  Serial.print("\n📡 WiFi...");
  
  wifiManager.setConfigPortalTimeout(180);
  wifiManager.setConnectTimeout(15);
  
  WiFiManagerParameter customServer("server", "Server address", serverHostname, 64);
  wifiManager.addParameter(&customServer);
  
  if (!wifiManager.autoConnect("MPU6050-Setup")) {
    Serial.println(" GAGAL! Restart...");
    ESP.restart();
  }
  
  strlcpy(serverHostname, customServer.getValue(), sizeof(serverHostname));
  if (strlen(serverHostname) == 0) strcpy(serverHostname, "gyro-server.local");
  
  Serial.println(" OK");
  Serial.printf("📡 IP: %s\n", WiFi.localIP().toString().c_str());
}

// ============ mDNS ============
void initMDNS() {
  Serial.print("\n🔍 mDNS...");
  if (MDNS.begin("mpu6050-sensor")) {
    Serial.println(" OK");
    // Daftarkan service agar ESP bisa ditemukan (opsional)
    MDNS.addService("http", "tcp", 80);
    resolveServer();
  } else {
    Serial.println(" GAGAL");
  }
}

void resolveServer() {
  Serial.printf("  Resolving %s...", serverHostname);
  
  // 1. Coba parse sebagai IP langsung (192.168.x.x)
  if (serverIP.fromString(serverHostname)) {
    serverResolved = true;
    Serial.printf(" OK (IP) -> %s\n", serverIP.toString().c_str());
    if (!wsConnected) connectWS();
    return;
  }
  
  // 2. Cari service HTTP via mDNS (method yang tersedia di semua versi)
  Serial.println();
  Serial.println("  🔍 Mencari service HTTP via mDNS...");
  int services = MDNS.queryService("http", "tcp");
  
  if (services > 0) {
    Serial.printf("  Found %d service(s):\n", services);
    for (int i = 0; i < services; i++) {
      String hostname = MDNS.hostname(i);
      IPAddress ip = MDNS.IP(i);
      uint16_t port = MDNS.port(i);
      
      Serial.printf("    [%d] %s @ %s:%d\n", i, hostname.c_str(), ip.toString().c_str(), port);
      
      // Cek apakah hostname cocok dengan SERVER_NAME
      if (hostname == SERVER_NAME || hostname == String(SERVER_NAME) + ".local") {
        serverIP = ip;
        serverResolved = true;
        Serial.printf("  ✅ Server ditemukan: %s -> %s\n", hostname.c_str(), ip.toString().c_str());
        if (!wsConnected) connectWS();
        return;
      }
    }
    
    // Jika tidak ada yang cocok, ambil yang pertama
    serverIP = MDNS.IP(0);
    serverResolved = true;
    Serial.printf("  ✅ Menggunakan service pertama: %s\n", serverIP.toString().c_str());
    if (!wsConnected) connectWS();
    return;
  }
  
  // 3. Coba hostByName (DNS biasa) - LANGSUNG tanpa .local
  IPAddress resolved;
  char mdnsName[64];
  snprintf(mdnsName, sizeof(mdnsName), "%s.local", SERVER_NAME);
  
  if (WiFi.hostByName(mdnsName, resolved)) {
    serverIP = resolved;
    serverResolved = true;
    strlcpy(serverHostname, mdnsName, sizeof(serverHostname));
    Serial.printf("  ✅ hostByName -> %s\n", serverIP.toString().c_str());
    if (!wsConnected) connectWS();
    return;
  }
  
  // 4. Coba hostByName tanpa .local
  if (WiFi.hostByName(SERVER_NAME, resolved)) {
    serverIP = resolved;
    serverResolved = true;
    strlcpy(serverHostname, SERVER_NAME, sizeof(serverHostname));
    Serial.printf("  ✅ DNS -> %s\n", serverIP.toString().c_str());
    if (!wsConnected) connectWS();
    return;
  }
  
  // 5. GAGAL
  serverResolved = false;
  Serial.println("  ❌ GAGAL!");
  Serial.printf("  ⚠️  Pastikan server sudah jalan di komputer.\n");
  Serial.printf("  💡 Masukkan IP server (contoh: 192.168.1.9) saat WiFi config.\n");
  Serial.printf("  💡 Reset ESP, connect ke WiFi 'MPU6050-Setup',\n");
  Serial.printf("  💡 buka 192.168.4.1, isi 'Server address' dengan IP.\n");
  Serial.printf("  📡 Gateway: %s\n", WiFi.gatewayIP().toString().c_str());
  Serial.println("  ⏳ Coba lagi dalam 30 detik...\n");
}

// ============ WEBSOCKET CLIENT ============
void initWebSocket() {
  webSocket.onEvent(webSocketEvent);
}

void connectWS() {
  if (serverIP.toString() == "0.0.0.0") return;
  
  Serial.printf("🔌 WS %s:%d...\n", serverIP.toString().c_str(), SERVER_PORT);
  webSocket.disconnect();
  webSocket.begin(serverIP.toString().c_str(), SERVER_PORT, "/");
  webSocket.setReconnectInterval(5000);
  webSocket.enableHeartbeat(15000, 3000, 5);
}

void reconnectWS() {
  if (!serverResolved) return;
  if (serverIP.toString() != "0.0.0.0") connectWS();
}

void webSocketEvent(WStype_t type, uint8_t* payload, size_t len) {
  switch(type) {
    case WStype_DISCONNECTED:
      wsConnected = false;
      Serial.println("❌ WS putus");
      break;
    case WStype_CONNECTED:
      wsConnected = true;
      Serial.println("✅ WS terhubung!");
      webSocket.sendTXT("{\"type\":\"register_esp\",\"device_id\":\"MPU6050\"}");
      break;
    case WStype_TEXT: {
      String r = String((char*)payload);
      if (r.indexOf("\"registered\"") > 0) Serial.println("✅ Terdaftar!");
      break;
    }
    default: break;
  }
}

void sendSensorData() {
  dataCount++;
  String j = buildJsonPayload();
  
  // Kirim via WebSocket (jika terhubung)
  if (wsConnected) {
    webSocket.sendTXT(j);
  }
  
  // SELALU kirim via Serial (untuk kabel USB / serial_bridge.py)
  // Ini path offline — tidak butuh WiFi/WS sama sekali
  Serial.println("SENSOR:" + j);
}

// ============ JSON PAYLOAD BUILDER (short keys = ~120 chars) ============
String buildJsonPayload() {
  String j = "{\"n\":" + String(dataCount);
  j += ",\"t\":" + String(millis());
  j += ",\"ax\":" + String(accelX_f,2) + ",\"ay\":" + String(accelY_f,2) + ",\"az\":" + String(accelZ_f,2);
  j += ",\"gx\":" + String(gyroX_f,2) + ",\"gy\":" + String(gyroY_f,2) + ",\"gz\":" + String(gyroZ_f,2);
  j += ",\"tmp\":" + String(temperature,1);
  j += ",\"r\":" + String(roll,1) + ",\"p\":" + String(pitch,1) + "}";
  return j;
}

// ============ SERIAL PRINT (debug, tiap 5 detik — tanpa printf) ============
void printData() {
  Serial.print("\n--- DATA #"); Serial.print(dataCount);
  Serial.print(" | Accel: "); Serial.print(accelX_f,2); Serial.print(" "); Serial.print(accelY_f,2); Serial.print(" "); Serial.print(accelZ_f,2);
  Serial.print(" | Gyro: "); Serial.print(gyroX_f,2); Serial.print(" "); Serial.print(gyroY_f,2); Serial.print(" "); Serial.print(gyroZ_f,2);
  Serial.print(" | Temp: "); Serial.print(temperature,1);
  Serial.print(" | WS:"); Serial.println(wsConnected ? "ON" : "OFF");
}