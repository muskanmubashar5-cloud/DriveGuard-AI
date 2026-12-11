import cv2
import time
import joblib
import numpy as np
import pandas as pd
import mediapipe as mp

from pathlib import Path
from ultralytics import YOLO

from ml_pipeline.scripts.extract_features import (
    create_landmarker,
    compute_ear,
    compute_mar,
    estimate_head_pose
)

# Project folder

BASE_DIR = Path(__file__).resolve().parent.parent

# AI Detection System

class DriverDetector:

    def __init__(self):

        self.model = joblib.load(
            BASE_DIR / "model/driveguard_model.pkl"
        )

        self.landmarker = create_landmarker(
            BASE_DIR / "models/face_landmarker.task"
        )

        self.phone_model = YOLO(
            str(BASE_DIR / "yolo11n.pt")
        )

        self.phone_ids = [
            i for i, name in self.phone_model.names.items()
            if name == "cell phone"
        ]

        self.left_eye = [362, 385, 387, 263, 373, 380]
        self.right_eye = [33, 160, 158, 133, 153, 144]

        self.blink_count = 0
        self.yawn_count = 0

        self.closed_start = None
        self.yawn_start = None
        self.away_start = None
        self.droop_start = None

        self.yawn_registered = False

        self.normal_pitch = None
        self.normal_yaw = None

    def detect(self, frame):

        height, width = frame.shape[:2]

        now = time.monotonic()

        warnings = []
        face_points = []

        status = "NO FACE DETECTED"

        avg_ear = 0
        mar = 0
        pitch_diff = 0
        yaw_diff = 0

        rgb = cv2.cvtColor(
            frame, cv2.COLOR_BGR2RGB
        )

        mp_image = mp.Image(
            image_format=mp.ImageFormat.SRGB,
            data=rgb
        )

        result = self.landmarker.detect(mp_image)

        if result.face_landmarks:

            landmarks = result.face_landmarks[0]
            face_points = [
                [float(lm.x), float(lm.y)]
                for lm in landmarks
            ]

            points = np.array([
                [lm.x * width, lm.y * height]
                for lm in landmarks
            ])

            left_ear = compute_ear(
                points, self.left_eye
            )

            right_ear = compute_ear(
                points, self.right_eye
            )

            avg_ear = (left_ear + right_ear) / 2

            mar = compute_mar(points)

            pitch, yaw, roll = estimate_head_pose(
                points, width, height
            )

            # Random Forest prediction

            features = {
                "left_ear": left_ear,
                "right_ear": right_ear,
                "avg_ear": avg_ear,
                "mar": mar,
                "head_pitch": pitch,
                "head_yaw": yaw,
                "head_roll": roll
            }

            input_data = pd.DataFrame(
                [features],
                columns=self.model.feature_names_in_
            )

            prediction = self.model.predict(input_data)[0]

            status = (
                "ACTIVE" if prediction == 0
                else "FATIGUE"
            )

            # Eye closure and blink detection

            if avg_ear < 0.20:

                if self.closed_start is None:
                    self.closed_start = now

                if now - self.closed_start >= 0.5:
                    warnings.append("EYES CLOSED")

            elif avg_ear > 0.23:

                if self.closed_start is not None:

                    duration = now - self.closed_start

                    if 0.05 <= duration < 0.5:
                        self.blink_count += 1

                self.closed_start = None

            elif self.closed_start is not None:

                if now - self.closed_start >= 0.5:
                    warnings.append("EYES CLOSED")

            # Yawning detection

            if mar > 0.22:

                if self.yawn_start is None:
                    self.yawn_start = now

                if now - self.yawn_start >= 0.5:

                    warnings.append("YAWNING")

                    if not self.yawn_registered:

                        self.yawn_count += 1
                        self.yawn_registered = True

            else:

                self.yawn_start = None
                self.yawn_registered = False

            # Normal head position

            if self.normal_pitch is None:

                self.normal_pitch = pitch
                self.normal_yaw = yaw

            pitch_diff = (
                pitch - self.normal_pitch + 180
            ) % 360 - 180

            yaw_diff = (
                yaw - self.normal_yaw + 180
            ) % 360 - 180

            # Looking away detection

            if abs(yaw_diff) > 15:

                if self.away_start is None:
                    self.away_start = now

            elif abs(yaw_diff) < 8:

                self.away_start = None

            if self.away_start is not None:

                if now - self.away_start >= 0.3:

                    warnings.append("LOOKING AWAY")
            # Head tilt detection

            if abs(pitch_diff) > 15:

                if self.droop_start is None:
                    self.droop_start = now

                if now - self.droop_start >= 0.5:
                    warnings.append("HEAD TILTED")

            else:

                self.droop_start = None

        else:

            self.closed_start = None
            self.yawn_start = None
            self.away_start = None
            self.droop_start = None
            self.yawn_registered = False

        # Mobile phone detection

        phone_detected = False

        phone_boxes = []

        results = self.phone_model.predict(
            frame,
            classes=self.phone_ids,
            conf=0.25,
            imgsz=416,
            verbose=False
        )

        for detection in results:

            for box in detection.boxes:

                phone_detected = True

                phone_boxes.append([
                    int(v)
                    for v in box.xyxy[0].tolist()
                ])

        if phone_detected:

            warnings.append("MOBILE PHONE")

        # Return results to website

        return {
            "status": status,
            "blink_count": self.blink_count,
            "yawn_count": self.yawn_count,
            "ear": round(float(avg_ear), 2),
            "mar": round(float(mar), 2),
            "pitch": round(float(pitch_diff), 2),
            "yaw": round(float(yaw_diff), 2),
            "phone_detected": phone_detected,
            "phone_boxes": phone_boxes,
            "face_points": face_points,
            "frame_width": width,
            "frame_height": height,
            "warnings": warnings,
            "alarm": bool(warnings)
        }
    def reset(self):
        self.normal_pitch = None
        self.normal_yaw = None

        self.closed_start = None
        self.yawn_start = None
        self.away_start = None
        self.droop_start = None

        self.yawn_registered = False

        self.blink_count = 0
        self.yawn_count = 0

        return {"message": "Calibration reset successfully"}

    def close(self):
        self.landmarker.close()


# Test model loading

if __name__ == "__main__":

    detector = DriverDetector()

    print("DriveGuard AI backend loaded successfully")

    detector.close()