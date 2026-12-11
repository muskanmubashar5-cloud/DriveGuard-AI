# DriveGuard AI — Intelligent Driver Fatigue Detection System

DriveGuard AI is an academic machine learning and computer vision project designed to detect early and severe signs of driver fatigue in real time using a standard webcam.

> **Project Status:** Initial setup only (folder structure and documentation). Model training, backend API implementation, and frontend dashboard development have **not** been started yet.

---

## 1. Objectives & Planned Features

DriveGuard AI analyzes live webcam video of a driver's face to monitor behavioral indicators of fatigue:
- **Eye closure** (prolonged eyelid closure / Eye Aspect Ratio, EAR)
- **Frequent blinking** (blink rate and closure duration trends)
- **Repeated yawning** (mouth opening / Mouth Aspect Ratio, MAR)
- **Head drooping** (head pitch/pose estimation)

Planned system capabilities:
- **Real-time webcam monitoring** with facial landmark extraction
- **Trained Random Forest classifier** predicting three driver states:
  - `Alert`
  - `Fatigued`
  - `Drowsy`
- **Audio and voice warnings** triggered when fatigue or drowsiness is detected
- **Fatigue risk assessment** summarizing risk score and behavioral indicators
- **Driving session history** persisted in SQLite
- **Modern analytics dashboard** built with React for live monitoring and historical review

---

## 2. Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Computer Vision | **Python**, **OpenCV**, **MediaPipe** | Webcam capture and facial landmark extraction |
| Machine Learning | **Scikit-learn** (Random Forest), **NumPy**, **Pandas** | Feature engineering, model training, evaluation, and inference |
| Backend API | **FastAPI**, **Uvicorn** | REST / WebSocket endpoints, detection pipeline, alert triggers |
| Database | **SQLite** (`sqlite3`) | Local storage for driving sessions, events, and risk summaries |
| Frontend Dashboard | **React** (with **Node.js** & **npm**) | Live monitoring view, risk analytics, and session history UI |

---

## 3. Project Folder Structure

```text
DriveGuard-AI/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI route handlers (sessions, detection, analytics)
│   │   ├── core/           # Application configuration and settings
│   │   ├── db/             # SQLite database connection, schema, and queries
│   │   ├── ml/             # Feature extraction, Random Forest inference, risk scoring
│   │   ├── services/       # Webcam processing, audio/voice alerts, session management
│   │   └── vision/         # OpenCV & MediaPipe landmark helpers (EAR, MAR, head pose)
│   └── tests/              # Backend unit and integration tests
├── data/
│   ├── raw/                # Raw video/image datasets (user-supplied, not generated)
│   └── processed/          # Extracted facial feature datasets (CSV) for training/testing
├── ml_pipeline/
│   ├── notebooks/          # Exploratory data analysis and experiment notebooks
│   └── scripts/            # Feature extraction, Random Forest training & evaluation scripts
├── models/                 # Saved trained Random Forest model files (.joblib) and metadata
├── frontend/
│   ├── public/             # Static assets and alert sound files
│   └── src/
│       ├── components/     # Reusable UI components (webcam feed, risk gauge, alerts)
│       ├── pages/          # Live Monitor, Analytics Dashboard, Session History pages
│       └── services/       # API client modules for communicating with FastAPI
├── docs/                   # Architecture diagrams and academic project notes
├── requirements.txt        # Pinned Python dependencies for .venv
└── README.md               # Project overview, setup guide, and development roadmap
```

---

## 4. Environment & Prerequisites

### System Tools
- **Python 3.14.8** & **pip 26.2.1** (verified compatible with `mediapipe`, `opencv-python`, `scikit-learn`, `fastapi`, and `uvicorn` via pre-built Windows wheels; `sqlite3` 3.50.4 is built in)
- **Node.js (LTS recommended, e.g., v20+ or v22+)** & **npm** — required for building and running the React frontend (`frontend/`)

### Python Libraries (to be installed in a virtual environment in a later step)
- `opencv-python`
- `mediapipe`
- `scikit-learn` (already available in the system Python environment as `1.9.1`)
- `fastapi` & `uvicorn`
- `numpy`, `pandas`, `joblib`

---

## 5. Step-by-Step Development Roadmap

1. **Environment Setup** — Install missing prerequisites (Node.js & npm), create a Python virtual environment, and install backend/ML dependencies.
2. **Dataset & Feature Extraction** — Collect or prepare a real driver drowsiness/fatigue dataset in `data/raw/`, extract EAR, MAR, blink, and head-pose features into `data/processed/`.
3. **Model Training & Evaluation** — Train the Random Forest classifier (`Alert`, `Fatigued`, `Drowsy`) in `ml_pipeline/scripts/`, evaluate using real validation metrics, and export the model to `models/`.
4. **Backend & Database** — Implement OpenCV + MediaPipe vision processing, Random Forest inference, SQLite session storage, audio/voice alerts, and FastAPI endpoints in `backend/`.
5. **Frontend Dashboard** — Scaffold the React app in `frontend/` with live webcam monitoring, fatigue risk assessment, and driving session history charts.
6. **Testing & Documentation** — Test end-to-end behavior with a live webcam and finalize academic documentation in `docs/`.
