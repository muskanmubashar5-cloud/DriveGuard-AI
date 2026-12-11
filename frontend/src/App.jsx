import { useState, useRef, useEffect } from "react";
import "./App.css";
import Analytics from "./Analytics";
import Home from "./Home";
const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const audioRef = useRef(null);
  const runningRef = useRef(false);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");

useEffect(() => {

  let cancelled = false;

  async function loadHistory() {
    try {
      const response = await fetch(
        `${API_URL}/alerts`
      );

      if (!response.ok) {
        throw new Error("History unavailable");
      }

      const data = await response.json();

      if (!cancelled) {
        setHistory(data);
        setHistoryError("");
      }

    } catch (err) {
      if (!cancelled) {
        setHistoryError("Unable to load saved records");
      }
    }
  }

  loadHistory();

  const interval = setInterval(loadHistory, 2000);

  return () => {
    cancelled = true;
    clearInterval(interval);
  };

}, []);

  const [results, setResults] = useState({
    status: "STANDBY",
    blink_count: 0,
    yawn_count: 0,
    ear: 0,
    mar: 0,
    pitch: 0,
    yaw: 0,
    warnings: [],
    phone_detected: false,
    alarm: false
  });

  // Start camera and monitoring

  async function startMonitoring() {
    try {
      setError("");

      audioRef.current = new AudioContext();
      await audioRef.current.resume();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: 640,
          height: 480
        },
        audio: false
      });

      streamRef.current = stream;
      videoRef.current.srcObject = stream;

      await videoRef.current.play();

      runningRef.current = true;
      setRunning(true);

    } catch (err) {
      streamRef.current?.getTracks().forEach(
        track => track.stop()
      );

      if (audioRef.current) {
        audioRef.current.close();
        audioRef.current = null;
      }

      setError(err.message);
    }
  }

  // Stop monitoring

  function stopMonitoring() {
    runningRef.current = false;

    streamRef.current?.getTracks().forEach(
      track => track.stop()
    );

    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setRunning(false);

    setResults(prev => ({
      ...prev,
      status: "STANDBY",
      warnings: [],
      alarm: false,
      phone_detected: false
    }));
  }

  // Send camera frames to AI backend

  useEffect(() => {
    if (!running) return;

    let cancelled = false;
    let timer;
    let previousWarnings = "";

    const controller = new AbortController();

    async function detectFrame() {
      try {
        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (!video || !canvas) return;

        if (video.readyState >= 2) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;

          const context = canvas.getContext("2d");

          context.drawImage(
            video,
            0,
            0,
            canvas.width,
            canvas.height
          );

          const blob = await new Promise(resolve =>
            canvas.toBlob(resolve, "image/jpeg", 0.85)
          );

          if (blob && !cancelled) {
            const formData = new FormData();

            formData.append("file", blob, "frame.jpg");

            const response = await fetch(
              `${API_URL}/detect`,
              {
                method: "POST",
                body: formData,
                signal: controller.signal
              }
            );

            if (!response.ok) {
              throw new Error("Backend detection failed");
            }

            const data = await response.json();

            if (!cancelled) {
              setResults(data);
              setError("");
            }
          }
        }

      } catch (err) {
        if (!cancelled) {
          setError("AI connection failed. Check backend.");

          setResults(prev => ({
            ...prev,
            status: "DISCONNECTED",
            warnings: [],
            alarm: false
          }));
        }
      } finally {
        if (!cancelled) {
          timer = setTimeout(detectFrame, 100);
        }
      }
    }

    detectFrame();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };

  }, [running]);

  // Continuous sound alarm

useEffect(() => {
  const audio = audioRef.current;

  if (!audio) return;

  audio.loop = true;
  audio.volume = 1.0;

  let stopTimer;

  if (running && results.alarm) {

    if (audio.paused) {
      audio.play().catch(err => {
        console.error("Alarm error:", err);
      });
    }

  } else if (running) {

    stopTimer = setTimeout(() => {
      audio.pause();
      audio.currentTime = 0;
    }, 700);

  } else {

    audio.pause();
    audio.currentTime = 0;

  }

  return () => {
    clearTimeout(stopTimer);
  };

}, [running, results.alarm]);

// Stop alarm when monitoring ends

useEffect(() => {
  return () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
  };
}, []);

  useEffect(() => {
    if (!running || !results.alarm) return;

    const audio = audioRef.current;

    if (!audio || audio.state === "closed") return;

    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.type = "square";
    oscillator.frequency.value = 2000;

    gain.gain.value = 0.2;

    oscillator.connect(gain);
    gain.connect(audio.destination);

    oscillator.start();

    return () => {
      oscillator.stop();
      oscillator.disconnect();
      gain.disconnect();
    };

  }, [running, results.alarm]);

  // Release audio after monitoring stops

  useEffect(() => {
    if (!running && audioRef.current) {
      audioRef.current.close();
      audioRef.current = null;
    }
  }, [running]);
  async function downloadReport() {

  try {

    const response = await fetch(
      `${API_URL}/alerts`
    );

    if (!response.ok) {
      throw new Error("Download failed");
    }

    const records = await response.json();

    if (records.length === 0) {
      alert("No detection records available.");
      return;
    }

    const headings = "ID,Date and Time,Detection,Category\n";

    const rows = records.map(item =>
      [
        item.id,
        item.timestamp,
        item.detection,
        item.status
      ].map(value =>
        '"' + String(value).replaceAll('"', '""') + '"'
      ).join(",")
    ).join("\n");

    const csv = headings + rows;

    const blob = new Blob(
      [csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "DriveGuard_Safety_Report.csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

  } catch {
    alert("Unable to download report. Check backend.");
  }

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

          <canvas ref={canvasRef} hidden />

          <div className="camera-buttons">

            <button
              className="start-button"
              onClick={startMonitoring}
              disabled={running}
            >
              Start Monitoring
            </button>

            <button
              className="stop-button"
              onClick={stopMonitoring}
              disabled={!running}
            >
              Stop Monitoring
            </button>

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
       <Analytics />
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

  <p>Detection records saved permanently in SQLite.</p>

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
