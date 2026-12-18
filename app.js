import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getDatabase, ref, onValue, get, set, update } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-database.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";

// IMPORTANT: Replace these values with the exact Web App config from
// Firebase Console > Project settings > Your apps > SDK setup and configuration.
const firebaseConfig = {
    apiKey: "AIzaSyCmdlAD8VWAhfQH_sS7ACSviLWF3M8IGak",
    authDomain: "aizza-3d822.firebaseapp.com",
    databaseURL: "https://aizza-3d822-default-rtdb.firebaseio.com",
    projectId: "aizza-3d822",
    storageBucket: "aizza-3d822.firebasestorage.app",
    messagingSenderId: "715346081633",
    appId: "1:715346081633:web:fe86bcb069f53868ffb720"
};

const $ = id => document.getElementById(id);
const requiredIds = [
    "temperature","humidity","connectionStatus","lastUpdate",
    "temperatureCondition","humidityCondition","historyTable",
    "graphDate","historyDate","motionStatus","led1Status","led2Status",
    "led1Button","led2Button","ledMessage","thresholdMessage","emailMessage",
    "temperatureLow","temperatureHigh","humidityLow","humidityHigh",
    "recipientEmail","emailEnabled","motionEmailEnabled","saveThresholds",
    "saveEmailSettings","sensorChart"
];
const missing = requiredIds.filter(id => !$(id));
if (missing.length) {
    console.error("Missing HTML elements:", missing);
    throw new Error("Dashboard HTML is incomplete. Missing: " + missing.join(", "));
}

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);

const sensorRef = ref(db, "ESP32_Data");
const led1ControlRef = ref(db, "LED_Control/LED1");
const led2ControlRef = ref(db, "LED_Control/LED2");
const led1StatusRef = ref(db, "LED_Status/LED1");
const led2StatusRef = ref(db, "LED_Status/LED2");
const motionRef = ref(db, "Motion_Status/detected");
const settingsRef = ref(db, "Activity8_Settings");

let thresholds = { temperatureLow:18, temperatureHigh:35, humidityLow:30, humidityHigh:80 };
let sensorRecords = [];
let led1Value = false;
let led2Value = false;
let sensorChart = null;

function localDateString(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth()+1).padStart(2,"0");
    const d = String(date.getDate()).padStart(2,"0");
    return `${y}-${m}-${d}`;
}
function setDefaultDates() {
    const today = localDateString();
    $("graphDate").value = today;
    $("historyDate").value = today;
}
function setConnectionStatus(connected, message) {
    $("connectionStatus").textContent = message || (connected ? "Connected" : "Disconnected");
    $("connectionStatus").classList.toggle("online", connected);
    $("connectionStatus").classList.toggle("offline", !connected);
}
function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
    })[c]);
}
function collectSensorRecords(data) {
    const records = [];
    if (!data || typeof data !== "object") return records;
    for (const date of Object.keys(data)) {
        const daily = data[date];
        if (!daily || typeof daily !== "object") continue;
        for (const time of Object.keys(daily)) {
            const reading = daily[time];
            if (!reading || typeof reading !== "object") continue;
            const temperature = Number(reading.temperature);
            const humidity = Number(reading.humidity);
            if (!Number.isFinite(temperature) || !Number.isFinite(humidity)) continue;
            records.push({date,time,temperature,humidity});
        }
    }
    records.sort((a,b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    return records;
}
function getLatestRecord(records) {
    return records.length ? records[records.length-1] : null;
}
function evaluateCondition(value, low, high, unit) {
    if (value < low) return `LOW - Below ${low}${unit}`;
    if (value > high) return `HIGH - Above ${high}${unit}`;
    return "NORMAL";
}
function updateSensorCards(record) {
    if (!record) {
        $("temperature").textContent = "--";
        $("humidity").textContent = "--";
        $("temperatureCondition").textContent = "Waiting for reading";
        $("humidityCondition").textContent = "Waiting for reading";
        $("lastUpdate").textContent = "No sensor data";
        return;
    }
    $("temperature").textContent = record.temperature.toFixed(1);
    $("humidity").textContent = record.humidity.toFixed(1);
    const tc = evaluateCondition(record.temperature, thresholds.temperatureLow, thresholds.temperatureHigh, "°C");
    const hc = evaluateCondition(record.humidity, thresholds.humidityLow, thresholds.humidityHigh, "%");
    $("temperatureCondition").textContent = tc;
    $("humidityCondition").textContent = hc;
    $("temperatureCondition").className = "condition " + (tc === "NORMAL" ? "normal" : "warning");
    $("humidityCondition").className = "condition " + (hc === "NORMAL" ? "normal" : "warning");
    $("lastUpdate").textContent = `${record.date} ${record.time}`;
}
function renderHistory() {
    const date = $("historyDate").value;
    const filtered = sensorRecords.filter(r => !date || r.date === date);
    if (!filtered.length) {
        $("historyTable").innerHTML = '<tr><td colspan="4">No sensor records found for this date.</td></tr>';
        return;
    }
    $("historyTable").innerHTML = filtered.slice().reverse().map(r =>
        `<tr><td>${escapeHTML(r.date)}</td><td>${escapeHTML(r.time)}</td><td>${r.temperature.toFixed(1)} °C</td><td>${r.humidity.toFixed(1)} %</td></tr>`
    ).join("");
}
function renderChart() {
    const date = $("graphDate").value;
    const filtered = sensorRecords.filter(r => !date || r.date === date);
    const canvas = $("sensorChart");
    if (typeof Chart === "undefined") {
        console.error("Chart.js did not load.");
        return;
    }
    if (sensorChart) sensorChart.destroy();
    sensorChart = new Chart(canvas, {
        type:"line",
        data:{
            labels:filtered.map(r=>r.time),
            datasets:[
                {label:"Temperature (°C)",data:filtered.map(r=>r.temperature),borderColor:"#d65b91",backgroundColor:"rgba(214,91,145,.12)",borderWidth:2,tension:.3,fill:false},
                {label:"Humidity (%)",data:filtered.map(r=>r.humidity),borderColor:"#8b78c9",backgroundColor:"rgba(139,120,201,.12)",borderWidth:2,tension:.3,fill:false}
            ]
        },
        options:{responsive:true,maintainAspectRatio:false,interaction:{intersect:false,mode:"index"},plugins:{legend:{position:"top"}},scales:{x:{title:{display:true,text:"Time"}},y:{title:{display:true,text:"Reading"}}}}
    });
}
function startSensorListener() {
    onValue(sensorRef, snapshot => {
        sensorRecords = collectSensorRecords(snapshot.val());
        updateSensorCards(getLatestRecord(sensorRecords));
        renderHistory();
        renderChart();
    }, error => {
        console.error("Sensor listener error:", error);
        $("lastUpdate").textContent = "Unable to read sensor data";
    });
}
async function loadSettings() {
    try {
        const snapshot = await get(settingsRef);
        if (!snapshot.exists()) return;
        const d = snapshot.val() || {};
        thresholds.temperatureLow = Number(d.temperatureLow ?? 18);
        thresholds.temperatureHigh = Number(d.temperatureHigh ?? 35);
        thresholds.humidityLow = Number(d.humidityLow ?? 30);
        thresholds.humidityHigh = Number(d.humidityHigh ?? 80);
        $("temperatureLow").value = thresholds.temperatureLow;
        $("temperatureHigh").value = thresholds.temperatureHigh;
        $("humidityLow").value = thresholds.humidityLow;
        $("humidityHigh").value = thresholds.humidityHigh;
        $("recipientEmail").value = d.recipientEmail || "";
        $("emailEnabled").checked = d.emailEnabled === true;
        $("motionEmailEnabled").checked = d.motionEmailEnabled === true;
        updateSensorCards(getLatestRecord(sensorRecords));
    } catch (error) {
        console.error("Unable to load settings:", error);
        $("thresholdMessage").textContent = "Unable to load settings. Check database rules.";
    }
}
$("saveThresholds").addEventListener("click", async () => {
    const values = {
        temperatureLow:Number($("temperatureLow").value),
        temperatureHigh:Number($("temperatureHigh").value),
        humidityLow:Number($("humidityLow").value),
        humidityHigh:Number($("humidityHigh").value)
    };
    if (Object.values(values).some(v => !Number.isFinite(v)) ||
        ["temperatureLow","temperatureHigh","humidityLow","humidityHigh"].some(id => $(id).value.trim()==="")) {
        $("thresholdMessage").textContent = "Please enter valid numbers in all fields.";
        return;
    }
    if (values.temperatureLow >= values.temperatureHigh) {
        $("thresholdMessage").textContent = "Temperature low must be lower than temperature high."; return;
    }
    if (values.humidityLow >= values.humidityHigh || values.humidityLow < 0 || values.humidityHigh > 100) {
        $("thresholdMessage").textContent = "Humidity must be between 0 and 100%, with low lower than high."; return;
    }
    try {
        await update(settingsRef, values);
        thresholds = values;
        updateSensorCards(getLatestRecord(sensorRecords));
        $("thresholdMessage").textContent = "Thresholds saved successfully!";
    } catch (error) {
        console.error(error);
        $("thresholdMessage").textContent = "Failed to save thresholds. Check Firebase Authentication and Database Rules.";
    }
});
$("saveEmailSettings").addEventListener("click", async () => {
    const recipientEmail = $("recipientEmail").value.trim();
    const emailEnabled = $("emailEnabled").checked;
    const motionEmailEnabled = $("motionEmailEnabled").checked;
    if ((emailEnabled || motionEmailEnabled) && !recipientEmail) {
        $("emailMessage").textContent = "Enter a recipient email before enabling notifications."; return;
    }
    if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
        $("emailMessage").textContent = "Enter a valid email address."; return;
    }
    try {
        await update(settingsRef, {recipientEmail,emailEnabled,motionEmailEnabled});
        $("emailMessage").textContent = "Email settings saved successfully!";
    } catch (error) {
        console.error(error);
        $("emailMessage").textContent = "Failed to save email settings. Check Firebase permissions.";
    }
});
onValue(motionRef, snap => {
    const detected = snap.val() === true;
    $("motionStatus").textContent = detected ? "MOTION DETECTED" : "No Motion";
    $("motionStatus").className = detected ? "warning" : "online";
}, error => {
    console.error("Motion status error:", error);
    $("motionStatus").textContent = "Unavailable";
});
function updateLEDDisplay(statusElement, button, value) {
    statusElement.textContent = value ? "ON" : "OFF";
    statusElement.className = value ? "led-status on" : "led-status off";
    button.textContent = value ? "Turn OFF" : "Turn ON";
}
onValue(led1StatusRef, snap => {
    led1Value = snap.val() === true;
    updateLEDDisplay($("led1Status"), $("led1Button"), led1Value);
}, error => console.error("LED1 status error:", error));
onValue(led2StatusRef, snap => {
    led2Value = snap.val() === true;
    updateLEDDisplay($("led2Status"), $("led2Button"), led2Value);
}, error => console.error("LED2 status error:", error));
async function toggleLED(controlRef, currentValue, name) {
    try {
        await set(controlRef, !currentValue);
        $("ledMessage").textContent = `${name} command sent.`;
    } catch (error) {
        console.error(error);
        $("ledMessage").textContent = `Unable to control ${name}. Check Firebase rules.`;
    }
}
$("led1Button").addEventListener("click", () => toggleLED(led1ControlRef,led1Value,"LED 1"));
$("led2Button").addEventListener("click", () => toggleLED(led2ControlRef,led2Value,"LED 2"));
$("historyDate").addEventListener("change",renderHistory);
$("graphDate").addEventListener("change",renderChart);

async function startApp() {
    setDefaultDates();
    if (Object.values(firebaseConfig).some(v => typeof v === "string" && v.startsWith("PASTE_"))) {
        setConnectionStatus(false, "Firebase config needed");
        $("thresholdMessage").textContent = "Add your real Firebase Web App configuration in app.js.";
        console.error("Firebase Web App configuration is incomplete.");
        return;
    }
    try {
        await signInAnonymously(auth);
        setConnectionStatus(true);
        startSensorListener();
        await loadSettings();
    } catch (error) {
        console.error("Firebase authentication error:", error);
        setConnectionStatus(false);
        $("thresholdMessage").textContent = "Firebase login failed. Enable Anonymous Authentication and check Database Rules.";
    }
}
startApp();
