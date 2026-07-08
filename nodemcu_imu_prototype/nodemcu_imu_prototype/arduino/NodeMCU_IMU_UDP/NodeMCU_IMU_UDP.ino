/*
  NodeMCU ESP8266 + MPU6050 IMU prototype
  - Mode Config: AP + web form for WiFi credential
  - Mode Siap: connect to WiFi, broadcast discovery beacon, accept /start and /stop command
  - Data stream: JSON over UDP every 10 ms to PC web server

  Hardware:
  NodeMCU D1(GPIO5) -> MPU6050 SCL
  NodeMCU D2(GPIO4) -> MPU6050 SDA
  NodeMCU 3V3       -> MPU6050 VCC
  NodeMCU GND       -> MPU6050 GND

  Mode Config:
  1) Tekan tombol RST 2 kali dalam 3 detik, atau
  2) Tahan tombol FLASH saat menekan RST.

  Catatan: RST tunggal hanya restart. Double reset dipakai agar RST dapat menjadi pemicu mode Config.
*/

#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <WiFiUdp.h>
#include <Wire.h>
#include <EEPROM.h>
#include <Ticker.h>

#define MPU_ADDR 0x68
#define EEPROM_SIZE 512
#define CONFIG_PIN 0  // Tombol FLASH NodeMCU = GPIO0/D3
#define DISCOVERY_PORT 4210
#define DEFAULT_DATA_PORT 5055
#define SAMPLE_INTERVAL_MS 10

const uint32_t CONFIG_MAGIC = 0x494D5531; // IMU1
const uint32_t DRD_MAGIC = 0xA5A55A5A;

struct DeviceConfig {
  uint32_t magic;
  char ssid[33];
  char pass[65];
  char deviceName[33];
};

struct DrdState {
  uint32_t magic;
};

DeviceConfig cfg;
ESP8266WebServer server(80);
WiFiUDP udp;
Ticker drdTicker;

String deviceId;
String modeName = "Config";
bool streaming = false;
IPAddress pcIp;
uint16_t dataPort = DEFAULT_DATA_PORT;
long activeSessionId = 0;
unsigned long lastSampleMs = 0;
unsigned long lastBeaconMs = 0;

void clearDoubleResetFlag() {
  DrdState st;
  st.magic = 0;
  ESP.rtcUserMemoryWrite(0, (uint32_t*)&st, sizeof(st));
}

bool isDoubleResetDetected() {
  DrdState st;
  ESP.rtcUserMemoryRead(0, (uint32_t*)&st, sizeof(st));
  if (st.magic == DRD_MAGIC) {
    clearDoubleResetFlag();
    return true;
  }
  st.magic = DRD_MAGIC;
  ESP.rtcUserMemoryWrite(0, (uint32_t*)&st, sizeof(st));
  drdTicker.once(3, clearDoubleResetFlag);
  return false;
}

void loadConfig() {
  EEPROM.begin(EEPROM_SIZE);
  EEPROM.get(0, cfg);
  if (cfg.magic != CONFIG_MAGIC) {
    memset(&cfg, 0, sizeof(cfg));
    cfg.magic = CONFIG_MAGIC;
    strcpy(cfg.deviceName, "NodeMCU-IMU");
  }
}

void saveConfig() {
  cfg.magic = CONFIG_MAGIC;
  EEPROM.put(0, cfg);
  EEPROM.commit();
}

String htmlHeader(String title) {
  String h = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>";
  h += "<title>" + title + "</title>";
  h += "<style>body{font-family:Arial;margin:22px;max-width:720px}input,button{padding:10px;margin:6px 0;width:100%;box-sizing:border-box}.card{border:1px solid #ddd;border-radius:10px;padding:16px;margin:10px 0}.muted{color:#666}</style>";
  h += "</head><body>";
  return h;
}

void handleRoot() {
  String h = htmlHeader("NodeMCU IMU");
  h += "<h2>NodeMCU IMU</h2>";
  h += "<div class='card'>";
  h += "<p><b>Device ID:</b> " + deviceId + "</p>";
  h += "<p><b>Mode:</b> " + modeName + "</p>";
  h += "<p><b>IP:</b> " + WiFi.localIP().toString() + "</p>";
  h += "<p><b>Streaming:</b> " + String(streaming ? "Ya" : "Tidak") + "</p>";
  h += "<p><a href='/config'>Konfigurasi WiFi</a> | <a href='/status'>Status JSON</a></p>";
  h += "</div></body></html>";
  server.send(200, "text/html", h);
}

void handleStatus() {
  String ip = (modeName == "Config") ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String json = "{";
  json += "\"device_id\":\"" + deviceId + "\",";
  json += "\"name\":\"" + String(cfg.deviceName) + "\",";
  json += "\"mode\":\"" + modeName + "\",";
  json += "\"ip\":\"" + ip + "\",";
  json += "\"streaming\":" + String(streaming ? "true" : "false") + ",";
  json += "\"session_id\":" + String(activeSessionId);
  json += "}";
  server.send(200, "application/json", json);
}

void handleConfigPage() {
  int n = WiFi.scanNetworks();
  String h = htmlHeader("Konfigurasi WiFi");
  h += "<h2>Konfigurasi WiFi Device</h2>";
  h += "<p class='muted'>Pilih SSID WiFi yang sama dengan PC operator.</p>";
  h += "<form method='POST' action='/save'>";
  h += "<label>Nama Device</label><input name='deviceName' value='" + String(cfg.deviceName) + "'>";
  h += "<label>SSID WiFi</label><input list='ssids' name='ssid' value='" + String(cfg.ssid) + "'>";
  h += "<datalist id='ssids'>";
  for (int i = 0; i < n; i++) {
    h += "<option value='" + WiFi.SSID(i) + "'>";
  }
  h += "</datalist>";
  h += "<label>Password WiFi</label><input type='password' name='pass' value='" + String(cfg.pass) + "'>";
  h += "<button type='submit'>Simpan dan Restart</button>";
  h += "</form>";
  h += "<p><a href='/'>Kembali</a></p>";
  h += "</body></html>";
  server.send(200, "text/html", h);
}

void handleSaveConfig() {
  String ssid = server.arg("ssid");
  String pass = server.arg("pass");
  String dn = server.arg("deviceName");
  ssid.toCharArray(cfg.ssid, sizeof(cfg.ssid));
  pass.toCharArray(cfg.pass, sizeof(cfg.pass));
  dn.toCharArray(cfg.deviceName, sizeof(cfg.deviceName));
  saveConfig();
  server.send(200, "text/html", "<html><body><h3>Konfigurasi disimpan. Device restart...</h3></body></html>");
  delay(800);
  ESP.restart();
}

void handleStart() {
  String ipStr = server.arg("server_ip");
  String portStr = server.arg("port");
  String sessionStr = server.arg("session_id");
  if (ipStr.length() == 0 || sessionStr.length() == 0) {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"server_ip dan session_id wajib\"}");
    return;
  }
  if (!pcIp.fromString(ipStr)) {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"server_ip tidak valid\"}");
    return;
  }
  dataPort = (portStr.length() > 0) ? portStr.toInt() : DEFAULT_DATA_PORT;
  activeSessionId = sessionStr.toInt();
  streaming = true;
  lastSampleMs = 0;
  server.send(200, "application/json", "{\"ok\":true,\"streaming\":true}");
}

void handleStop() {
  streaming = false;
  server.send(200, "application/json", "{\"ok\":true,\"streaming\":false}");
}

void setupWebRoutes() {
  server.on("/", HTTP_GET, handleRoot);
  server.on("/status", HTTP_GET, handleStatus);
  server.on("/config", HTTP_GET, handleConfigPage);
  server.on("/save", HTTP_POST, handleSaveConfig);
  server.on("/start", HTTP_GET, handleStart);
  server.on("/stop", HTTP_GET, handleStop);
  server.begin();
}

void mpuWrite(byte reg, byte data) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(data);
  Wire.endTransmission(true);
}

int16_t readWord() {
  int16_t hi = Wire.read();
  int16_t lo = Wire.read();
  return (hi << 8) | lo;
}

bool readMPU(float &ax, float &ay, float &az, float &gx, float &gy, float &gz, float &tempC) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)14, (uint8_t)true) != 14) return false;

  int16_t rawAx = readWord();
  int16_t rawAy = readWord();
  int16_t rawAz = readWord();
  int16_t rawTemp = readWord();
  int16_t rawGx = readWord();
  int16_t rawGy = readWord();
  int16_t rawGz = readWord();

  ax = rawAx / 16384.0; // g
  ay = rawAy / 16384.0;
  az = rawAz / 16384.0;
  tempC = (rawTemp / 340.0) + 36.53;
  gx = rawGx / 131.0; // deg/s
  gy = rawGy / 131.0;
  gz = rawGz / 131.0;
  return true;
}

void initMPU() {
  Wire.begin(D2, D1); // SDA, SCL untuk NodeMCU
  delay(100);
  mpuWrite(0x6B, 0x00); // wake up
  mpuWrite(0x1C, 0x00); // accel ±2g
  mpuWrite(0x1B, 0x00); // gyro ±250 dps
}

void sendBeacon() {
  String ip = (modeName == "Config") ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String payload = "{";
  payload += "\"type\":\"imu_beacon\",";
  payload += "\"device_id\":\"" + deviceId + "\",";
  payload += "\"name\":\"" + String(cfg.deviceName) + "\",";
  payload += "\"mode\":\"" + modeName + "\",";
  payload += "\"ip\":\"" + ip + "\",";
  payload += "\"streaming\":" + String(streaming ? "true" : "false");
  payload += "}";

  IPAddress bcast;
  if (modeName == "Config") {
    bcast = IPAddress(192, 168, 4, 255);
  } else {
    bcast = IPAddress(255, 255, 255, 255);
  }
  udp.beginPacket(bcast, DISCOVERY_PORT);
  udp.write((const uint8_t*)payload.c_str(), payload.length());
  udp.endPacket();
}

void sendSample() {
  float ax, ay, az, gx, gy, gz, tempC;
  if (!readMPU(ax, ay, az, gx, gy, gz, tempC)) return;

  String payload = "{";
  payload += "\"type\":\"imu_sample\",";
  payload += "\"device_id\":\"" + deviceId + "\",";
  payload += "\"session_id\":" + String(activeSessionId) + ",";
  payload += "\"t_ms\":" + String(millis()) + ",";
  payload += "\"ax\":" + String(ax, 5) + ",";
  payload += "\"ay\":" + String(ay, 5) + ",";
  payload += "\"az\":" + String(az, 5) + ",";
  payload += "\"gx\":" + String(gx, 5) + ",";
  payload += "\"gy\":" + String(gy, 5) + ",";
  payload += "\"gz\":" + String(gz, 5) + ",";
  payload += "\"temp\":" + String(tempC, 2);
  payload += "}";

  udp.beginPacket(pcIp, dataPort);
  udp.write((const uint8_t*)payload.c_str(), payload.length());
  udp.endPacket();
}

void startConfigMode() {
  modeName = "Config";
  streaming = false;
  WiFi.mode(WIFI_AP_STA);
  String apName = "IMU-CONFIG-" + deviceId.substring(deviceId.length() - 4);
  WiFi.softAP(apName.c_str(), "12345678");
  udp.begin(DISCOVERY_PORT);
  setupWebRoutes();
  Serial.println("Mode Config aktif");
  Serial.print("SSID AP: "); Serial.println(apName);
  Serial.print("Config IP: "); Serial.println(WiFi.softAPIP());
}

bool startReadyMode() {
  modeName = "Siap";
  WiFi.mode(WIFI_STA);
  WiFi.begin(cfg.ssid, cfg.pass);
  Serial.print("Menghubungkan WiFi: "); Serial.println(cfg.ssid);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi gagal. Masuk mode Config.");
    return false;
  }
  udp.begin(DISCOVERY_PORT);
  setupWebRoutes();
  Serial.print("Mode Siap. IP: "); Serial.println(WiFi.localIP());
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(CONFIG_PIN, INPUT_PULLUP);

  deviceId = "ESP8266-" + String(ESP.getChipId(), HEX);
  deviceId.toUpperCase();
  loadConfig();
  initMPU();

  bool forceConfig = isDoubleResetDetected() || (digitalRead(CONFIG_PIN) == LOW);
  bool hasWifi = strlen(cfg.ssid) > 0;
  if (forceConfig || !hasWifi) {
    startConfigMode();
  } else {
    if (!startReadyMode()) startConfigMode();
  }
}

void loop() {
  server.handleClient();

  unsigned long now = millis();
  if (now - lastBeaconMs >= 1000) {
    lastBeaconMs = now;
    sendBeacon();
  }

  if (streaming && WiFi.status() == WL_CONNECTED && now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    sendSample();
  }
}
