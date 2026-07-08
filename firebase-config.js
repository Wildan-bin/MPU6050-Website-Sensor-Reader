// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCJhHKf0cFvgynMTsT2xoDNGPoCajbYIU4",
  authDomain: "mpu-gyro-data.firebaseapp.com",
  databaseURL: "https://mpu-gyro-data-default-rtdb.firebaseio.com",
  projectId: "mpu-gyro-data",
  storageBucket: "mpu-gyro-data.firebasestorage.app",
  messagingSenderId: "746919599846",
  appId: "1:746919599846:web:fe566b65d412107f242527",
  measurementId: "G-9HE3ZS28QY"
};

// Inisialisasi Firebase
firebase.initializeApp(firebaseConfig);

// Buat variabel database GLOBAL
const database = firebase.database();

console.log("✅ Firebase initialized successfully!");
console.log("📡 Database URL:", firebaseConfig.databaseURL);