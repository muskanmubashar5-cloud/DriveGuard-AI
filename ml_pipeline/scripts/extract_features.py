"""Extract static facial landmarks and drowsiness features from UTA-RLDD images.

Reads the train.txt, val.txt, and test.txt manifests inside data/raw/uta-rldd/,
checks for duplicate images and conflicting labels across all splits, extracts
EAR, MAR, and head-pose angles using MediaPipe FaceLandmarker + OpenCV, and
writes clean CSV files to data/processed/.

Note on labels and temporal features:
- Labels are binary: Active = 0, Fatigue = 1.
- Blink frequency and eye-closure duration are NOT computed here because these
  are standalone static frames; temporal blink tracking belongs in live webcam
  monitoring.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import math
import re
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision


# Standard MediaPipe Face Mesh indices for 6-point Eye Aspect Ratio (EAR)
LEFT_EYE_IDX = [362, 385, 387, 263, 373, 380]
RIGHT_EYE_IDX = [33, 160, 158, 133, 153, 144]

# Inner mouth landmarks for Mouth Aspect Ratio (MAR):
# corners (61, 291) and 3 vertical lip pairs
MOUTH_CORNERS = (61, 291)
MOUTH_VERTICAL_PAIRS = [(81, 178), (13, 14), (311, 402)]

# 6 canonical facial landmarks for 3D head pose estimation via cv2.solvePnP
POSE_LANDMARK_IDS = [1, 152, 263, 33, 291, 61]
MODEL_3D_POINTS = np.array(
    [
        (0.0, 0.0, 0.0),          # Nose tip (1)
        (0.0, -330.0, -65.0),     # Chin (152)
        (-225.0, 170.0, -135.0),  # Left eye outer corner (263)
        (225.0, 170.0, -135.0),   # Right eye outer corner (33)
        (-150.0, -150.0, -125.0), # Left mouth corner (291)
        (150.0, -150.0, -125.0),  # Right mouth corner (61)
    ],
    dtype=np.float64,
)

CLASS_NAMES = {0: "Active", 1: "Fatigue"}


def extract_filename_prefix(filename: str) -> str:
    """Extract a filename prefix as an imperfect proxy for source/session."""
    m = re.match(r"^(img_[a-zA-Z0-9]+)_", filename)
    if m:
        return m.group(1)
    if filename.startswith("image"):
        return "image"
    return "numeric"


def compute_sha256(file_path: Path) -> str:
    """Return the SHA-256 hex digest of a file."""
    hasher = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def load_clean_manifest(raw_dir: Path) -> tuple[list[dict], dict]:
    """Load train.txt, val.txt, and test.txt and exclude duplicates/conflicts."""
    raw_entries = []
    for split in ("train", "val", "test"):
        manifest_path = raw_dir / f"{split}.txt"
        if not manifest_path.exists():
            raise FileNotFoundError(f"Manifest not found: {manifest_path}")

        with open(manifest_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                rel_path, label_str = line.rsplit(" ", 1)
                label = int(label_str)
                if label not in CLASS_NAMES:
                    continue
                img_path = raw_dir / rel_path
                if not img_path.exists():
                    continue
                raw_entries.append(
                    {
                        "split": split,
                        "rel_path": rel_path.replace("\\", "/"),
                        "abs_path": img_path,
                        "label": label,
                        "class_name": CLASS_NAMES[label],
                        "filename_prefix": extract_filename_prefix(img_path.name),
                    }
                )

    # Group by SHA-256 hash to detect duplicates and label conflicts across splits
    by_hash: dict[str, list[dict]] = defaultdict(list)
    for entry in raw_entries:
        entry["sha256"] = compute_sha256(entry["abs_path"])
        by_hash[entry["sha256"]].append(entry)

    clean_entries = []
    conflicting_excluded = 0
    duplicate_excluded = 0

    for items in by_hash.values():
        unique_labels = {item["label"] for item in items}
        if len(unique_labels) > 1:
            # Exclude all copies when the same image appears with conflicting labels
            conflicting_excluded += len(items)
            continue
        # Keep the first occurrence and exclude extra exact duplicates
        clean_entries.append(items[0])
        duplicate_excluded += len(items) - 1

    audit = {
        "manifest_total": len(raw_entries),
        "unique_valid": len(clean_entries),
        "conflicting_excluded": conflicting_excluded,
        "duplicate_excluded": duplicate_excluded,
    }
    return clean_entries, audit


def euclidean_distance(p1: np.ndarray, p2: np.ndarray) -> float:
    """Compute 2D Euclidean distance between two landmark points."""
    return float(np.linalg.norm(p1 - p2))


def compute_ear(landmarks_xy: np.ndarray, indices: list[int]) -> float:
    """Compute 6-point Eye Aspect Ratio (EAR)."""
    p1, p2, p3, p4, p5, p6 = [landmarks_xy[i] for i in indices]
    vertical_1 = euclidean_distance(p2, p6)
    vertical_2 = euclidean_distance(p3, p5)
    horizontal = euclidean_distance(p1, p4)
    if horizontal <= 1e-6:
        return 0.0
    return (vertical_1 + vertical_2) / (2.0 * horizontal)


def compute_mar(landmarks_xy: np.ndarray) -> float:
    """Compute Mouth Aspect Ratio (MAR) from inner vertical lip openings."""
    left_c = landmarks_xy[MOUTH_CORNERS[0]]
    right_c = landmarks_xy[MOUTH_CORNERS[1]]
    mouth_width = euclidean_distance(left_c, right_c)
    if mouth_width <= 1e-6:
        return 0.0
    vertical_sum = sum(
        euclidean_distance(landmarks_xy[top], landmarks_xy[bot])
        for top, bot in MOUTH_VERTICAL_PAIRS
    )
    return vertical_sum / (len(MOUTH_VERTICAL_PAIRS) * mouth_width)


def estimate_head_pose(
    landmarks_xy: np.ndarray, image_width: int, image_height: int
) -> tuple[float, float, float]:
    """Estimate head pitch, yaw, and roll (in degrees) using cv2.solvePnP."""
    image_2d_points = np.array(
        [landmarks_xy[idx] for idx in POSE_LANDMARK_IDS], dtype=np.float64
    )
    focal_length = float(image_width)
    camera_matrix = np.array(
        [
            [focal_length, 0.0, image_width / 2.0],
            [0.0, focal_length, image_height / 2.0],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    dist_coeffs = np.zeros((4, 1), dtype=np.float64)

    success, rotation_vec, _ = cv2.solvePnP(
        MODEL_3D_POINTS,
        image_2d_points,
        camera_matrix,
        dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not success:
        return 0.0, 0.0, 0.0

    rotation_mat, _ = cv2.Rodrigues(rotation_vec)
    # Decompose rotation matrix to Euler angles (in degrees)
    sy = math.sqrt(rotation_mat[0, 0] ** 2 + rotation_mat[1, 0] ** 2)
    singular = sy < 1e-6
    if not singular:
        pitch = math.degrees(math.atan2(rotation_mat[2, 1], rotation_mat[2, 2]))
        yaw = math.degrees(math.atan2(-rotation_mat[2, 0], sy))
        roll = math.degrees(math.atan2(rotation_mat[1, 0], rotation_mat[0, 0]))
    else:
        pitch = math.degrees(math.atan2(-rotation_mat[1, 2], rotation_mat[1, 1]))
        yaw = math.degrees(math.atan2(-rotation_mat[2, 0], sy))
        roll = 0.0

    return float(pitch), float(yaw), float(roll)


def create_landmarker(model_path: Path) -> mp_vision.FaceLandmarker:
    """Create a MediaPipe FaceLandmarker configured for single static images."""
    base_options = mp_python.BaseOptions(model_asset_path=str(model_path))
    options = mp_vision.FaceLandmarkerOptions(
        base_options=base_options,
        running_mode=mp_vision.RunningMode.IMAGE,
        num_faces=1,
        min_face_detection_confidence=0.5,
        min_face_presence_confidence=0.5,
    )
    return mp_vision.FaceLandmarker.create_from_options(options)


def select_balanced_sample(entries: list[dict], limit: int) -> list[dict]:
    """Select up to `limit` entries balanced across splits and classes."""
    if limit <= 0 or limit >= len(entries):
        return entries

    buckets: dict[tuple[str, int], list[dict]] = defaultdict(list)
    for e in entries:
        buckets[(e["split"], e["label"])].append(e)

    keys = sorted(buckets.keys())
    selected = []
    idx = 0
    while len(selected) < limit:
        added_any = False
        for k in keys:
            if idx < len(buckets[k]) and len(selected) < limit:
                selected.append(buckets[k][idx])
                added_any = True
        if not added_any:
            break
        idx += 1
    return selected


_WORKER_LANDMARKER: mp_vision.FaceLandmarker | None = None


def _init_worker(model_path_str: str) -> None:
    """Initialize one MediaPipe FaceLandmarker per worker process."""
    global _WORKER_LANDMARKER
    _WORKER_LANDMARKER = create_landmarker(Path(model_path_str))


def _process_single_entry(entry: dict) -> tuple[bool, dict]:
    """Process one image using the worker's FaceLandmarker instance."""
    assert _WORKER_LANDMARKER is not None
    bgr = cv2.imread(str(entry["abs_path"]))
    if bgr is None:
        return False, {
            "image_path": entry["rel_path"],
            "split": entry["split"],
            "label": entry["label"],
            "class_name": entry["class_name"],
            "reason": "unreadable_image",
        }

    height, width = bgr.shape[:2]
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
    result = _WORKER_LANDMARKER.detect(mp_image)

    if not result.face_landmarks:
        return False, {
            "image_path": entry["rel_path"],
            "split": entry["split"],
            "label": entry["label"],
            "class_name": entry["class_name"],
            "reason": "no_face_detected",
        }

    face_lms = result.face_landmarks[0]
    landmarks_xy = np.array(
        [(lm.x * width, lm.y * height) for lm in face_lms], dtype=np.float64
    )

    left_ear = compute_ear(landmarks_xy, LEFT_EYE_IDX)
    right_ear = compute_ear(landmarks_xy, RIGHT_EYE_IDX)
    avg_ear = (left_ear + right_ear) / 2.0
    mar = compute_mar(landmarks_xy)
    pitch, yaw, roll = estimate_head_pose(landmarks_xy, width, height)

    return True, {
        "image_path": entry["rel_path"],
        "split": entry["split"],
        "label": entry["label"],
        "class_name": entry["class_name"],
        "filename_prefix": entry["filename_prefix"],
        "left_ear": round(left_ear, 6),
        "right_ear": round(right_ear, 6),
        "avg_ear": round(avg_ear, 6),
        "mar": round(mar, 6),
        "head_pitch": round(pitch, 4),
        "head_yaw": round(yaw, 4),
        "head_roll": round(roll, 4),
    }


def run_extraction(
    raw_dir: Path,
    out_dir: Path,
    model_path: Path,
    limit: int = 0,
    workers: int = 4,
) -> None:
    """Extract features from manifest images and save CSV files to out_dir."""
    entries, audit = load_clean_manifest(raw_dir)
    print("Manifest audit:", audit, flush=True)

    target_entries = select_balanced_sample(entries, limit)
    num_workers = 1 if limit > 0 else max(1, workers)
    print(
        f"Processing {len(target_entries)} images (limit={limit}, workers={num_workers})...",
        flush=True,
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "image_path",
        "split",
        "label",
        "class_name",
        "filename_prefix",
        "left_ear",
        "right_ear",
        "avg_ear",
        "mar",
        "head_pitch",
        "head_yaw",
        "head_roll",
    ]

    extracted_rows: list[dict] = []
    skipped_rows: list[dict] = []
    extracted_counts: Counter = Counter()
    skipped_counts: Counter = Counter()

    def record_result(ok: bool, row: dict) -> None:
        if ok:
            extracted_rows.append(row)
            extracted_counts[(row["split"], row["class_name"])] += 1
        else:
            skipped_rows.append(row)
            skipped_counts[(row["split"], row["class_name"])] += 1

    if num_workers == 1:
        _init_worker(str(model_path))
        try:
            for i, entry in enumerate(target_entries, start=1):
                ok, row = _process_single_entry(entry)
                record_result(ok, row)
                if i % 500 == 0 or i == len(target_entries):
                    print(
                        f"  Processed {i}/{len(target_entries)} | "
                        f"extracted={len(extracted_rows)} | skipped={len(skipped_rows)}",
                        flush=True,
                    )
        finally:
            if _WORKER_LANDMARKER is not None:
                _WORKER_LANDMARKER.close()
    else:
        with ProcessPoolExecutor(
            max_workers=num_workers,
            initializer=_init_worker,
            initargs=(str(model_path),),
        ) as executor:
            for i, (ok, row) in enumerate(
                executor.map(_process_single_entry, target_entries, chunksize=25),
                start=1,
            ):
                record_result(ok, row)
                if i % 500 == 0 or i == len(target_entries):
                    print(
                        f"  Processed {i}/{len(target_entries)} | "
                        f"extracted={len(extracted_rows)} | skipped={len(skipped_rows)}",
                        flush=True,
                    )

    prefix = "sample_50_" if limit > 0 else ""

    # Write combined CSV
    combined_csv = out_dir / f"{prefix}uta_rldd_features.csv"
    with open(combined_csv, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(extracted_rows)

    # Write per-split CSVs when running the full extraction
    if limit == 0:
        for split in ("train", "val", "test"):
            split_csv = out_dir / f"{split}_features.csv"
            split_rows = [r for r in extracted_rows if r["split"] == split]
            with open(split_csv, "w", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=fieldnames)
                writer.writeheader()
                writer.writerows(split_rows)

    # Write skipped-images log CSV
    skipped_csv = out_dir / f"{prefix}skipped_images.csv"
    with open(skipped_csv, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f, fieldnames=["image_path", "split", "label", "class_name", "reason"]
        )
        writer.writeheader()
        writer.writerows(skipped_rows)

    print("\n--- Extraction Summary ---")
    print(f"Combined CSV saved: {combined_csv} ({len(extracted_rows)} rows)")
    print(f"Skipped CSV saved:  {skipped_csv} ({len(skipped_rows)} rows)")
    print("Extracted by (split, class):", dict(sorted(extracted_counts.items())))
    print("Skipped by (split, class):  ", dict(sorted(skipped_counts.items())))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract EAR, MAR, and head-pose features from UTA-RLDD images."
    )
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw/uta-rldd"))
    parser.add_argument("--out-dir", type=Path, default=Path("data/processed"))
    parser.add_argument(
        "--model-path", type=Path, default=Path("models/face_landmarker.task")
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Optional max number of images to process (e.g., 50 for a quick test).",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=4,
        help="Number of parallel worker processes for full extraction.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    run_extraction(
        raw_dir=args.raw_dir,
        out_dir=args.out_dir,
        model_path=args.model_path,
        limit=args.limit,
        workers=args.workers,
    )
