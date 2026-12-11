import cv2
import numpy as np
import time

from contextlib import asynccontextmanager
from threading import Lock

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from backend.detection import DriverDetector

from backend.database import (
    init_database,
    save_alert,
    get_alerts,
    get_statistics
)


# Load AI models and database

@asynccontextmanager
async def lifespan(app):

    init_database()

    app.state.detector = DriverDetector()

    app.state.active_warnings = set()
    app.state.last_detection = None

    print("DriveGuard AI models loaded successfully")

    try:
        yield
    finally:
        app.state.detector.close()


# Create FastAPI application

app = FastAPI(
    title="DriveGuard AI",
    description="Driver Drowsiness and Distraction Detection",
    version="1.0",
    lifespan=lifespan
)


# Allow frontend connection

# Allow frontend connection

import os

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000"
]

frontend_url = os.getenv("FRONTEND_URL")

if frontend_url:
    allowed_origins.append(frontend_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)


# Home endpoint

@app.get("/")
def home():

    return {
        "project": "DriveGuard AI",
        "message": "Backend is running successfully",
        "status": "online"
    }


# Health check

@app.get("/health")
def health():

    return {
        "status": "healthy",
        "models_loaded": True,
        "database_connected": True
    }


# AI detection endpoint

@app.post("/detect")
def detect(file: UploadFile = File(...)):

    image_data = file.file.read(5 * 1024 * 1024 + 1)

    if len(image_data) > 5 * 1024 * 1024:

        raise HTTPException(
            status_code=413,
            detail="Image is too large"
        )

    image_array = np.frombuffer(
        image_data,
        dtype=np.uint8
    )

    frame = cv2.imdecode(
        image_array,
        cv2.IMREAD_COLOR
    )

    if frame is None:

        raise HTTPException(
            status_code=400,
            detail="Invalid image"
        )

    with detection_lock:

        results = app.state.detector.detect(frame)

        now = time.monotonic()

        # Reset previous warnings after monitoring gap

        if (
            app.state.last_detection is not None
            and now - app.state.last_detection > 5
        ):
            app.state.active_warnings = set()

        app.state.last_detection = now

        # Find new warnings

        current_warnings = set(results["warnings"])

        new_warnings = (
            current_warnings
            - app.state.active_warnings
        )

        # Save new warnings in database

        for warning in sorted(new_warnings):

            if warning == "EYES CLOSED":

                category = "DROWSINESS"

            elif warning in [
                "LOOKING AWAY",
                "MOBILE PHONE"
            ]:

                category = "DISTRACTION"

            else:

                category = "WARNING"

            save_alert(warning, category)

        app.state.active_warnings = current_warnings

    return results


# Get saved alert history

@app.get("/alerts")
def alerts():

    return get_alerts()


# Get detection statistics

@app.get("/statistics")
def statistics():

    return get_statistics()
@app.post("/reset")
def reset_monitoring():

    with detection_lock:

        app.state.detector.reset()

        app.state.active_warnings = set()

        app.state.last_detection = None

    return {
        "status": "success",
        "message": "Monitoring calibration reset"
    }