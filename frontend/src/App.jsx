import { useState, useRef, useEffect } from "react";
import "./App.css";
import Analytics from "./Analytics";
import Home from "./Home";
import { initializeDetector, detectFrame, resetDetector } from "./detector";

const STORAGE_KEY = "driveguard_alerts";
const initialResults = {
  status: "STANDBY", blink_count: 0, yawn_count: 0,
  ear: 0, mar: 0, pitch: 0, yaw: 0, warnings: [],
  phone_detected: false, alarm: false, face_points: [], phone_boxes: []
};
function readAlerts() {
  const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  return Array.isArray(value) ? value : [];
}
function App() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const audioRef = useRef(null);
  const runningRef = useRef(false);
  const startingRef = useRef(false);
  const inFlight = useRef(null);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [results, setResults] = useState(initialResults);

  useEffect(() => {
    try { setHistory(readAlerts()); }
    catch { setHistoryError("Unable to load saved records"); }
    return () => {
      runningRef.current = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (audioRef.current && audioRef.current.state !== "closed") audioRef.current.close().catch(console.error);
    };
  }, []);

  async function startMonitoring() {
    if (startingRef.current || runningRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError("");
    try {
      audioRef.current = new AudioContext();
      await audioRef.current.resume();
      if (inFlight.current) await inFlight.current.catch(() => {});
      await initializeDetector();
      resetDetector();
      setResults(initialResults);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 }, audio: false
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      runningRef.current = true;
      setRunning(true);
    } catch (err) {
      stopMonitoring();
      setError(err.message || String(err));
      console.error(err);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  function stopMonitoring() {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setRunning(false);
    setResults(prev => ({ ...prev, status: "STANDBY", warnings: [], alarm: false, phone_detected: false, face_points: [], phone_boxes: [] }));
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio && audio.state !== "closed") audio.close().catch(console.error);
  }

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer;
    const lastSaved = new Map();
    async function runDetection() {
      try {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth) return;
        const pending = detectFrame(video);
        inFlight.current = pending;
        const data = await pending;
        if (cancelled || !runningRef.current) return;
        setResults(data);
        setError("");
        try {
          const alerts = readAlerts();
          let changed = false;
          const now = Date.now();
          for (const warning of data.warnings || []) {
            if (now - (lastSaved.get(warning) ?? -Infinity) < 3000) continue;
            lastSaved.set(warning, now);
            alerts.unshift({ id: crypto.randomUUID(), timestamp: new Date(now).toISOString(), detection: warning,
              status: warning === "EYES CLOSED" ? "DROWSINESS" : ["LOOKING AWAY", "MOBILE PHONE"].includes(warning) ? "DISTRACTION" : "WARNING" });
            changed = true;
          }
          if (changed) {
            const records = alerts.slice(0, 1000);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
            setHistory(records);
            setHistoryError("");
          }
        } catch { setHistoryError("Unable to save records in this browser"); }
      } catch (err) {
        if (!cancelled && runningRef.current) {
          console.error(err);
          setError("AI detection failed: " + (err.message || err));
          setResults(prev => ({ ...prev, status: "UNAVAILABLE", warnings: [], alarm: false, face_points: [], phone_boxes: [] }));
        }
      } finally {
        if (!cancelled && runningRef.current) timer = setTimeout(runDetection, 100);
      }
    }
    runDetection();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [running]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!running || !results.alarm || !audio || audio.state === "closed") return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "square";
    oscillator.frequency.value = 2000;
    gain.gain.value = 0.15;
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    return () => { oscillator.stop(); oscillator.disconnect(); gain.disconnect(); };
  }, [running, results.alarm]);

  function downloadReport() {
    try {
      const records = readAlerts();
      if (!records.length) { alert("No detection records available."); return; }
      const rows = records.map(item => [item.id, item.timestamp, item.detection, item.status]
        .map(value => '"' + String(value).replaceAll('"', '""') + '"').join(","));
      const csv = ["ID,Date and Time,Detection,Category", ...rows].join("\n");
      const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8;"}));
      const link = document.createElement("a");
      link.href = url;
      link.download = "DriveGuard_Safety_Report.csv";
      document.body.appendChild(link);
      link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { alert("Unable to download saved records."); }
  }
  const features = [
    ["Eye Closure", "EYES CLOSED"],
    ["Yawning", "YAWNING"],
    ["Looking Away", "LOOKING AWAY"],
    ["Head Movement", "HEAD TILTED"],
    ["Mobile Phone", "MOBILE PHONE"]
  ];

  return (
    <div className="dashboard">
     <Home />

      <header className="navbar" id="monitor">
        <div className="brand">
          <h1>DriveGuard AI</h1>
          <p>Intelligent Driver Safety System</p>
        </div>

        <span className={running ? "online" : "offline"}>
          {running ? "● LIVE MONITORING" : "● STANDBY"}
        </span>
      </header>

      <section className="intro">
        <h2>Driver Monitoring Dashboard</h2>

        <p>
          Real-time AI-powered drowsiness and
          distraction detection.
        </p>
      </section>

      {error && (
        <div className="error-message">{error}</div>
      )}

      <div className="stats-grid">

        <div className="stat-card">
          <p>Driver Status</p>
          <h2 className={results.alarm ? "red" : "green"}>
            {results.alarm ? "WARNING" : results.status}
          </h2>
        </div>

        <div className="stat-card">
          <p>Total Blinks</p>
          <h2>{results.blink_count}</h2>
        </div>

        <div className="stat-card">
          <p>Total Yawns</p>
          <h2>{results.yawn_count}</h2>
        </div>

        <div className="stat-card">
          <p>Alarm Status</p>
          <h2 className={results.alarm ? "red" : "green"}>
            {results.alarm ? "ON" : "OFF"}
          </h2>
        </div>

      </div>

      <div className="monitoring-grid">

        <section className="camera-card">

          <h2>Live Camera</h2>

          <div className="camera-container">

            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
            />
            {running && (
  <svg
    className="detection-overlay"
    viewBox={`0 0 ${results.frame_width || 640} ${results.frame_height || 480}`}
    preserveAspectRatio="xMidYMid meet"
  >

    {/* Green facial landmarks */}

    {(results.face_points || []).map((point, index) => (
      <circle
        key={index}
        cx={point[0] * (results.frame_width || 640)}
        cy={point[1] * (results.frame_height || 480)}
        r="1.3"
        fill="#00ff00"
      />
    ))}

    {/* Red mobile phone boxes */}

    {(results.phone_boxes || []).map((box, index) => (
      <g key={index}>
        <rect
          x={box[0]}
          y={box[1]}
          width={box[2] - box[0]}
          height={box[3] - box[1]}
          fill="none"
          stroke="#ff3040"
          strokeWidth="3"
        />

        <text
          x={box[0]}
          y={Math.max(20, box[1] - 8)}
          fill="#ff3040"
          fontSize="16"
          fontWeight="bold"
        >
          Mobile Phone
        </text>
      </g>
    ))}

  </svg>
)}
            {!running && (
              <div className="camera-placeholder">
                Camera is currently off
              </div>
            )}

            {results.alarm && (
              <div className="camera-warning">
                {results.warnings.join(" | ")}
              </div>
            )}

          </div>

          

          <div className="camera-buttons">

            <button
              className="start-button"
              onClick={startMonitoring}
              disabled={running || starting}
            >
              {starting ? "Loading AI models..." : "Start Monitoring"}
            </button>

            <button
              className="stop-button"
              onClick={stopMonitoring}
              disabled={!running}
            >
              Stop Monitoring
            </button>

            <button className="start-button" onClick={() => { resetDetector(); setResults(initialResults); }} disabled={running || starting}>Reset Calibration</button>

          </div>

        </section>

        <section className="detection-card">

          <h2>AI Detection Features</h2>

          {features.map(([name, warning]) => (
            <div className="feature-row" key={name}>

              <span>{name}</span>

              <span className={
                results.warnings.includes(warning)
                  ? "red"
                  : "green"
              }>
                {!running
                  ? "Standby"
                  : error
                    ? "Unavailable"
                    : results.warnings.includes(warning)
                      ? "Warning"
                      : "Monitoring"}
              </span>

            </div>
          ))}

          <h2>Live Measurements</h2>

          <div className="feature-row">
            <span>Eye Aspect Ratio</span>
            <strong>{results.ear}</strong>
          </div>

          <div className="feature-row">
            <span>Mouth Aspect Ratio</span>
            <strong>{results.mar}</strong>
          </div>

          <div className="feature-row">
            <span>Head Pitch</span>
            <strong>{results.pitch}°</strong>
          </div>

          <div className="feature-row">
            <span>Head Yaw</span>
            <strong>{results.yaw}°</strong>
          </div>

        </section>

      </div>
      <div id="analytics">
       <Analytics records={history} />
      </div>
      <section className="history-card" id="history">

  <div className="history-header">

  <h2>Alert History</h2>

  <button
    className="download-button"
    onClick={downloadReport}
  >
    Download Report
  </button>

</div>

  <p>Detection records saved in this browser.</p>

  {historyError && (
    <p className="red">{historyError}</p>
  )}

  {history.length === 0 ? (
    <p>No alerts recorded yet.</p>
  ) : (
    history.map(item => (
      <div className="history-row" key={item.id}>

        <span>
          {new Date(item.timestamp).toLocaleString()}
        </span>

        <strong className="red">
          {item.detection}
        </strong>

        <span>{item.status}</span>

      </div>
    ))
  )}

</section>
      <footer>
        DriveGuard AI — AI-Powered Driver Safety Prototype
      </footer>

    </div>
  );
}

export default App;
