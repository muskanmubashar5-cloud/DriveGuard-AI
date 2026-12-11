import { useState, useRef, useEffect } from "react";
import "./App.css";
import Analytics from "./Analytics";
import Home from "./Home";
import {
  initializeDetector,
  detectFrame,
  resetDetector
} from "./detector";

const STORAGE_KEY = "driveguard_sessions_v2";
const OLD_STORAGE_KEY = "driveguard_alerts";

const initialResults = {
  status: "STANDBY",
  blink_count: 0,
  yawn_count: 0,
  ear: 0,
  mar: 0,
  pitch: 0,
  yaw: 0,
  warnings: [],
  phone_detected: false,
  alarm: false,
  face_points: [],
  phone_boxes: []
};

function createSession() {
  return {
    id: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    endedAt: null,
    blink_count: 0,
    yawn_count: 0,
    alerts: []
  };
}

function loadSessions() {
  const saved = localStorage.getItem(STORAGE_KEY);

  if (saved) {
    const parsed = JSON.parse(saved);

    if (!Array.isArray(parsed.sessions)) {
      throw new Error("Invalid saved session data");
    }

    return parsed;
  }

  const oldAlerts = JSON.parse(
    localStorage.getItem(OLD_STORAGE_KEY) || "[]"
  );

  const current = createSession();

  const sessions = [];

  if (Array.isArray(oldAlerts) && oldAlerts.length) {
    sessions.push({
      id: "legacy-records",
      startedAt: oldAlerts[oldAlerts.length - 1].timestamp,
      endedAt: oldAlerts[0].timestamp,
      blink_count: null,
      yawn_count: null,
      alerts: oldAlerts
    });
  }

  sessions.push(current);

  return {
    currentId: current.id,
    sessions
  };
}

function App() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const audioRef = useRef(null);

  const runningRef = useRef(false);
  const startingRef = useRef(false);
  const inFlight = useRef(null);

  const storeRef = useRef({
    currentId: null,
    sessions: []
  });

  const [store, setStore] = useState({
    currentId: null,
    sessions: []
  });

  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [mode, setMode] = useState("current");

  const [results, setResults] = useState(initialResults);

  function saveStore(nextStore) {
    storeRef.current = nextStore;
    setStore(nextStore);

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(nextStore)
      );

      setHistoryError("");
      return true;

    } catch (err) {
      console.error(err);

      setHistoryError(
        "Unable to save records permanently in this browser."
      );

      return false;
    }
  }

  function updateCurrentSession(update) {
    const previous = storeRef.current;

    const nextStore = {
      ...previous,
      sessions: previous.sessions.map(session =>
        session.id === previous.currentId
          ? update(session)
          : session
      )
    };

    return saveStore(nextStore);
  }

  useEffect(() => {
    try {
      const saved = loadSessions();
      saveStore(saved);

    } catch (err) {
      console.error(err);
      setHistoryError("Unable to load saved records.");
    }

    return () => {
      runningRef.current = false;

      streamRef.current?.getTracks().forEach(
        track => track.stop()
      );

      if (
        audioRef.current &&
        audioRef.current.state !== "closed"
      ) {
        audioRef.current.close().catch(console.error);
      }
    };
  }, []);

  function beginNewSession() {
    const previous = storeRef.current;
    const session = createSession();

    const previousSessions =
      previous.sessions.filter(item =>
        item.alerts.length > 0 ||
        item.blink_count > 0 ||
        item.yawn_count > 0
      );

    saveStore({
      currentId: session.id,
      sessions: [...previousSessions, session]
    });

    setMode("current");
    setSuccessMessage("");
  }

  async function startMonitoring() {
    if (startingRef.current || runningRef.current) return;

    startingRef.current = true;
    setStarting(true);
    setError("");
    setSuccessMessage("");

    try {
      audioRef.current = new AudioContext();

      await audioRef.current.resume();

      if (inFlight.current) {
        await inFlight.current.catch(() => {});
      }

      await initializeDetector();

      resetDetector();
      setResults(initialResults);

      const stream =
        await navigator.mediaDevices.getUserMedia({
          video: {
            width: 640,
            height: 480
          },
          audio: false
        });

      streamRef.current = stream;
      videoRef.current.srcObject = stream;

      await videoRef.current.play();

      beginNewSession();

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
    const wasRunning = runningRef.current;

    runningRef.current = false;

    streamRef.current?.getTracks().forEach(
      track => track.stop()
    );

    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setRunning(false);

    if (wasRunning) {
      updateCurrentSession(session => ({
        ...session,
        endedAt: new Date().toISOString()
      }));
    }

    setResults(previous => ({
      ...previous,
      status: "STANDBY",
      warnings: [],
      alarm: false,
      phone_detected: false,
      face_points: [],
      phone_boxes: []
    }));

    const audio = audioRef.current;
    audioRef.current = null;

    if (audio && audio.state !== "closed") {
      audio.close().catch(console.error);
    }
  }

  useEffect(() => {
    if (!running) return;

    let cancelled = false;
    let timer;

    const lastSaved = new Map();

    async function runDetection() {
      try {
        const video = videoRef.current;

        if (
          !video ||
          video.readyState < 2 ||
          !video.videoWidth
        ) {
          return;
        }

        const pending = detectFrame(video);
        inFlight.current = pending;

        const data = await pending;

        if (cancelled || !runningRef.current) {
          return;
        }

        setResults(data);
        setError("");

        const now = Date.now();
        const newAlerts = [];

        for (const warning of data.warnings || []) {

          if (
            now -
            (lastSaved.get(warning) ?? -Infinity)
            < 3000
          ) {
            continue;
          }

          lastSaved.set(warning, now);

          newAlerts.push({
            id: crypto.randomUUID(),
            timestamp: new Date(now).toISOString(),
            detection: warning,

            status:
              ["EYES CLOSED", "YAWNING"].includes(warning)
                ? "DROWSINESS"
                : ["LOOKING AWAY", "MOBILE PHONE"]
                  .includes(warning)
                ? "DISTRACTION"
                : "WARNING"
          });
        }

        const currentSession =
          storeRef.current.sessions.find(
            session =>
              session.id === storeRef.current.currentId
          );

        const blinkCount = Number(data.blink_count) || 0;
        const yawnCount = Number(data.yawn_count) || 0;

        if (
          currentSession &&
          (
            newAlerts.length > 0 ||
            currentSession.blink_count !== blinkCount ||
            currentSession.yawn_count !== yawnCount
          )
        ) {
          updateCurrentSession(session => ({
            ...session,
            blink_count: blinkCount,
            yawn_count: yawnCount,
            alerts: [
              ...newAlerts,
              ...session.alerts
            ]
          }));
        }

      } catch (err) {

        if (!cancelled && runningRef.current) {

          console.error(err);

          setError(
            "AI detection failed: " +
            (err.message || err)
          );

          setResults(previous => ({
            ...previous,
            status: "UNAVAILABLE",
            warnings: [],
            alarm: false,
            face_points: [],
            phone_boxes: []
          }));
        }

      } finally {

        if (!cancelled && runningRef.current) {
          timer = setTimeout(runDetection, 100);
        }
      }
    }

    runDetection();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };

  }, [running]);

  useEffect(() => {
    const audio = audioRef.current;

    if (
      !running ||
      !results.alarm ||
      !audio ||
      audio.state === "closed"
    ) {
      return;
    }

    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.type = "square";
    oscillator.frequency.value = 2000;
    gain.gain.value = 0.15;

    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();

    return () => {
      oscillator.stop();
      oscillator.disconnect();
      gain.disconnect();
    };

  }, [running, results.alarm]);

  const currentSession =
    store.sessions.find(
      session => session.id === store.currentId
    );

  const selectedSessions =
    mode === "all"
      ? store.sessions
      : currentSession
        ? [currentSession]
        : [];

  const totalBlinks =
    selectedSessions.reduce(
      (total, session) =>
        total + (session.blink_count || 0),
      0
    );

  const totalYawns =
    selectedSessions.reduce(
      (total, session) =>
        total + (session.yawn_count || 0),
      0
    );

  const history = selectedSessions
    .flatMap(session => session.alerts || [])
    .sort(
      (a, b) =>
        new Date(b.timestamp) - new Date(a.timestamp)
    );

  const hasLegacyRecords = selectedSessions.some(
    session => session.blink_count === null
  );

  async function clearRecords(clearEverything) {

    if (runningRef.current || startingRef.current) {
      alert(
        "Please stop monitoring before clearing records."
      );
      return;
    }

    const confirmed = window.confirm(
      clearEverything
        ? "Delete ALL previous and current records? This cannot be undone."
        : "Delete only the current session? Previous sessions will remain saved."
    );

    if (!confirmed) return;

    try {

      if (inFlight.current) {
        await inFlight.current.catch(() => {});
      }

      if (runningRef.current || startingRef.current) {
        return;
      }

      const previous = storeRef.current;
      const emptySession = createSession();

      const nextStore = {
        currentId: emptySession.id,

        sessions: clearEverything
          ? [emptySession]
          : [
              ...previous.sessions.filter(
                session =>
                  session.id !== previous.currentId
              ),
              emptySession
            ]
      };

      // Save deletion before updating the interface.

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(nextStore)
      );

      if (clearEverything) {
        localStorage.removeItem(OLD_STORAGE_KEY);
      }

      storeRef.current = nextStore;
      setStore(nextStore);

      resetDetector();

      setResults({ ...initialResults });
      setHistoryError("");
      setError("");

      setSuccessMessage(
        clearEverything
          ? "All records cleared successfully."
          : "Current records cleared. Previous records are still saved."
      );

    } catch (err) {
      console.error(err);
      setHistoryError("Unable to clear records.");
    }
  }

  function downloadReport() {

    if (
      history.length === 0 &&
      totalBlinks === 0 &&
      totalYawns === 0
    ) {
      alert("No detection records available.");
      return;
    }

    const escapeCSV = value =>
      '"' +
      String(value ?? "").replaceAll('"', '""') +
      '"';

    const rows = [
      ["DriveGuard AI Safety Report"],
      ["Record Type", mode === "all" ? "All Records" : "Current Records"],
      ["Total Recorded Blinks", totalBlinks],
      ["Total Recorded Yawns", totalYawns],
      ["Total Alerts", history.length],
      [],
      [
        "Session ID",
        "Session Start",
        "Session End",
        "Blinks",
        "Yawns",
        "Total Alerts"
      ],

      ...selectedSessions.map(session => [
        session.id,
        session.startedAt,
        session.endedAt || "",
        session.blink_count ?? "Unavailable",
        session.yawn_count ?? "Unavailable",
        session.alerts.length
      ]),

      [],
      ["ID", "Date and Time", "Detection", "Category"],

      ...history.map(item => [
        item.id,
        item.timestamp,
        item.detection,
        item.status
      ])
    ];

    const csv = rows
      .map(row => row.map(escapeCSV).join(","))
      .join("\n");

    const url = URL.createObjectURL(
      new Blob(
        [csv],
        { type: "text/csv;charset=utf-8;" }
      )
    );

    const link = document.createElement("a");

    link.href = url;

    link.download =
      mode === "all"
        ? "DriveGuard_All_Records.csv"
        : "DriveGuard_Current_Records.csv";

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(
      () => URL.revokeObjectURL(url),
      1000
    );
  }

  const features = [
    ["Eye Closure", "EYES CLOSED"],
    ["Yawning", "YAWNING"],
    ["Looking Away", "LOOKING AWAY"],
    ["Head Movement", "HEAD TILTED"],
    ["Mobile Phone", "MOBILE PHONE"]
  ];

  const buttonStyle = {
    border: "none",
    borderRadius: "8px",
    padding: "12px 18px",
    color: "#ffffff",
    fontSize: "14px",
    fontWeight: "600",
    cursor: "pointer"
  };

  const summaryStyle = {
    flex: "1",
    minWidth: "130px",
    border: "1px solid #64748b",
    borderRadius: "10px",
    padding: "20px",
    textAlign: "center"
  };

  return (

    <div className="dashboard">

      <Home />

      <header className="navbar" id="monitor">

        <div className="brand">
          <h1>DriveGuard AI</h1>
          <p>Intelligent Driver Safety System</p>
        </div>

        <span className={running ? "online" : "offline"}>

          {running
            ? "● LIVE MONITORING"
            : "● STANDBY"}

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
        <div className="error-message">
          {error}
        </div>
      )}

      <div className="stats-grid"
        style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>

        <div className="stat-card">

          <p>Driver Status</p>

          <h2 className={
            results.alarm ? "red" : "green"
          }>

            {results.alarm
              ? "WARNING"
              : results.status}

          </h2>

        </div>

        <div className="stat-card">

          <p>Alarm Status</p>

          <h2 className={
            results.alarm ? "red" : "green"
          }>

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
                viewBox={
                  `0 0 ${results.frame_width || 640} ${results.frame_height || 480}`
                }
                preserveAspectRatio="xMidYMid meet"
              >

                {(results.face_points || []).map(
                  (point, index) => (

                    <circle
                      key={index}
                      cx={
                        point[0] *
                        (results.frame_width || 640)
                      }
                      cy={
                        point[1] *
                        (results.frame_height || 480)
                      }
                      r="1.3"
                      fill="#00ff00"
                    />

                  )
                )}

                {(results.phone_boxes || []).map(
                  (box, index) => (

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

                  )
                )}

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

              {starting
                ? "Loading AI models..."
                : "Start Monitoring"}

            </button>

            <button
              className="stop-button"
              onClick={stopMonitoring}
              disabled={!running}
            >

              Stop Monitoring

            </button>

            <button
              className="start-button"
              onClick={() => {
                resetDetector();
                setResults(initialResults);
              }}
              disabled={running || starting}
            >

              Reset Calibration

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

      {/* Record Management */}

      <section className="history-card">

        <h2>Detection Records</h2>

        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "12px",
          margin: "20px 0"
        }}>

          <button
            style={{
              ...buttonStyle,
              backgroundColor:
                mode === "current"
                  ? "#2563eb"
                  : "#334155"
            }}
            aria-pressed={mode === "current"}
            onClick={() => {
              setMode("current");
              setSuccessMessage("");
            }}
          >

            Current Records

          </button>

          <button
            style={{
              ...buttonStyle,
              backgroundColor:
                mode === "all"
                  ? "#2563eb"
                  : "#334155"
            }}
            aria-pressed={mode === "all"}
            onClick={() => {
              setMode("all");
              setSuccessMessage("");
            }}
          >

            View All Records

          </button>

        </div>

        <p style={{
          color: "#38bdf8",
          fontWeight: "600",
          marginBottom: "15px"
        }}>

          {mode === "all"
            ? "Showing all previous and current sessions"
            : "Showing current or most recent session"}

        </p>

        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "15px",
          margin: "20px 0"
        }}>

          <div style={summaryStyle}>

            <p>Total Blinks</p>
            <h2>{totalBlinks}</h2>

          </div>

          <div style={summaryStyle}>

            <p>Total Yawns</p>
            <h2>{totalYawns}</h2>

          </div>

          <div style={summaryStyle}>

  <p>Eyes Closed Alerts</p>
  <h2 style={{ color: "#38bdf8" }}>
    {history.filter(
      item => item.detection === "EYES CLOSED"
    ).length}
  </h2>

</div>

<div style={summaryStyle}>

  <p>Looking Away Alerts</p>
  <h2 style={{ color: "#f59e0b" }}>
    {history.filter(
      item => item.detection === "LOOKING AWAY"
    ).length}
  </h2>

</div>

<div style={summaryStyle}>

  <p>Head Tilt Alerts</p>
  <h2 style={{ color: "#2dd4bf" }}>
    {history.filter(
      item => item.detection === "HEAD TILTED"
    ).length}
  </h2>

</div>

<div style={summaryStyle}>

  <p>Mobile Phone Alerts</p>
  <h2 style={{ color: "#fb7185" }}>
    {history.filter(
      item => item.detection === "MOBILE PHONE"
    ).length}
  </h2>

</div>
        </div>

        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "12px",
          margin: "15px 0"
        }}>

          <button
            style={{
              ...buttonStyle,
              backgroundColor:
                running || starting
                  ? "#64748b"
                  : "#d97706"
            }}
            onClick={() => clearRecords(false)}
            disabled={running || starting}
          >

            Clear Current Records

          </button>

          <button
            style={{
              ...buttonStyle,
              backgroundColor:
                running || starting
                  ? "#64748b"
                  : "#dc2626"
            }}
            onClick={() => clearRecords(true)}
            disabled={running || starting}
          >

            Clear All Records

          </button>

          <button
            style={{
              ...buttonStyle,
              backgroundColor: "#16a34a"
            }}
            onClick={downloadReport}
          >

            Download Report

          </button>

        </div>

        {successMessage && (

          <p style={{
            color: "#34d399",
            fontWeight: "600",
            margin: "15px 0"
          }}>

            {successMessage}

          </p>

        )}

        {(running || starting) && (

          <p>
            Stop monitoring before clearing records.
          </p>

        )}

        {historyError && (

          <p className="red">
            {historyError}
          </p>

        )}

        {hasLegacyRecords && (

          <p style={{ color: "#fbbf24" }}>

            Older alerts are included, but their
            original blink and yawn totals were not
            saved and are unavailable.

          </p>

        )}

        <p>
          Each time you start monitoring, a new
          session is created. Previous sessions
          remain saved in this browser.
        </p>

      </section>

      {/* Analytics follows selected record mode */}

      <div id="analytics">

        <p style={{
          color: "#38bdf8",
          fontWeight: "600",
          margin: "15px 0"
        }}>

          Analytics:
          {" "}
          {mode === "all"
            ? "All Records"
            : "Current Records"}

        </p>

        <Analytics records={history} />

      </div>

      {/* Alert History follows selected record mode */}

      <section className="history-card" id="history">

        <div className="history-header">

          <h2>

            {mode === "all"
              ? "All Alert History"
              : "Current Alert History"}

            {" "}({history.length})

          </h2>

        </div>

        <p>

          {mode === "all"
            ? "Alerts from all saved monitoring sessions."
            : "Alerts from the current monitoring session."}

        </p>

        {history.length === 0 ? (

          <p>No alerts recorded yet.</p>

        ) : (

          history.map(item => (

            <div className="history-row" key={item.id}>

              <span>

                {new Date(
                  item.timestamp
                ).toLocaleString()}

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