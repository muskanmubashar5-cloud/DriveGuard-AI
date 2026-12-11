# Dataset Inspection Summary — Kaggle UTA-RLDD Image Dataset

> **Phase 2 Inspection Status:** Complete. Extracted from `data/raw/uta-rldd/uta-rldd.zip.zip` (`2.98 GB` compressed / `3.04 GB` uncompressed) with original archive preserved untouched.

---

## 1. Folder Structure & Split Counts

```text
data/raw/uta-rldd/
├── uta-rldd.zip.zip   # Original downloaded archive (preserved)
├── train/
│   ├── active/        # 5,862 .jpg files (2,670 are exact duplicates of train/fatigue/)
│   └── fatigue/       # 3,192 .jpg files
├── val/
│   ├── active/        # 912 .jpg files
│   └── fatigue/       # 912 .jpg files (109 omitted from val.txt)
├── test/
│   ├── active/        # 456 .jpg files
│   └── fatigue/       # 453 .jpg files
├── train.txt          # 6,384 entries (3,192 label 0, 3,192 label 1)
├── val.txt            # 1,715 entries (912 label 0, 803 label 1)
└── test.txt           # 909 entries (456 label 0, 453 label 1)
```

| Split | Folder `active` | Folder `fatigue` | Folder Total | `.txt` Label `0` | `.txt` Label `1` | `.txt` Total | Missing from `.txt` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `train` | 5,862 | 3,192 | 9,054 | 3,192 | 3,192 | 6,384 | 2,670 (`train/active`) |
| `val` | 912 | 912 | 1,824 | 912 | 803 | 1,715 | 109 (`val/fatigue`) |
| `test` | 456 | 453 | 909 | 456 | 453 | 909 | 0 |
| **Total** | **7,230** | **4,557** | **11,787** | **4,560** | **4,448** | **9,008** | **2,779** |

---

## 2. Class Labels & Data Quality Findings

1. **Binary classes only:** `active` (`0`) and `fatigue` (`1`). Unlike the original 3-class UTA-RLDD video dataset (`Alert`, `Low Vigilant`, `Drowsy`), this Kaggle image package provides two classes.
2. **Corrupted images:** `0` out of `11,787` (all images decode cleanly as `RGB` JPEGs).
3. **Cross-class duplicates (`2,670` exact SHA-256 matches):**
   - All `2,670` images in `train/active/` that are missing from `train.txt` are byte-identical copies of `train/fatigue/` images.
   - All `3,192` `train/active/` images listed in `train.txt` have `0` duplicates in `train/fatigue/`.
   - **Rule:** Always read training/validation/test lists from `train.txt`, `val.txt`, and `test.txt` rather than raw folder traversal.
4. **Cross-split exact duplicates:** `0` byte-identical files shared across `train`, `val`, and `test`.
5. **Label/folder consistency:** `0` entries in `.txt` files are missing on disk or disagree with their parent class folder.

---

## 3. Participant IDs & Data Leakage

- **No explicit participant IDs** are provided in folders or `.txt` files.
- `8,117` images follow `img_<letter>_<frame>.jpg` (`img_a` through `img_k`, 11 prefixes), and every one of those 11 prefixes appears in **all three splits** (`train`, `val`, and `test`).
- The remaining `3,670` images (`image_*` and numeric filenames) also lack participant IDs.
- **Conclusion:** Participant-level **data leakage cannot be ruled out** in the pre-made split; same-person frames exist across `train`, `val`, and `test`.

---

## 4. Adjusted Feature Extraction Plan (Static Images)

Because this dataset contains **static `.jpg` frames** rather than continuous videos:

1. **Clean Manifest Selection:** Use `train.txt`, `val.txt`, and `test.txt` (`9,008` verified images) to eliminate the `2,670` mislabeled duplicates in `train/active/`.
2. **Static Landmark Feature Extraction (`data/processed/`):** Use OpenCV + MediaPipe to extract per-image geometric features:
   - **Eye Aspect Ratio (EAR):** left EAR, right EAR, mean EAR, EAR asymmetry
   - **Mouth Aspect Ratio (MAR):** mouth opening ratio (yawn/slackness cue)
   - **Head Pose:** pitch, yaw, roll angles (head droop/tilt cue)
   - **Normalized Eye/Face Ratios & Detection Flag**
3. **Handling Binary Labels & Temporal Cues:**
   - Train the Random Forest classifier on the binary labels (`Active` vs `Fatigue`) with probability outputs.
   - Combine model probability with **sliding-window temporal blink/closure tracking** during Phase 4 real-time webcam inference to distinguish early fatigue from severe drowsiness (`Alert` / `Fatigued` / `Drowsy` alerts).
4. **Leakage-Resistant Evaluation:**
   - In addition to evaluating on `test.txt`, run a **prefix-grouped split evaluation** across the 11 identifiable `img_a`–`img_k` subjects (holding out unseen prefixes) so test metrics reflect generalization to unseen faces.
