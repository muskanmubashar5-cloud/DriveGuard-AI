# Dataset Description: UTA Real-Life Drowsiness Dataset (UTA-RLDD)

> **Phase 2 Status:** Dataset inspection and documentation complete. **No large video archives have been downloaded yet** pending user approval.

---

## 1. Original Source & Links

- **Official Project Page:** <https://sites.google.com/view/utarldd/home>
- **Official Dataset Repository (Google Drive):** <https://drive.google.com/drive/folders/1d_QwgpMXnLY_FmLYXDn7TLcw0D-svXEl>
- **Official Paper (arXiv):** <https://arxiv.org/abs/1904.07312>
- **Official Companion Code (GitHub):** <https://github.com/rezaghoddoosian/Early-Drowsiness-Detection>
- **Alternative Source Provided:** <https://www.kaggle.com/datasets/minhngt02/uta-rldd>
  - *Availability note:* Anonymous HTTP checks to this Kaggle URL returned `404 Not Found` at inspection time (the dataset may be private, removed, or require Kaggle sign-in). The official Google Drive repository above is publicly accessible.

---

## 2. Dataset Overview & Structure

The **University of Texas at Arlington Real-Life Drowsiness Dataset (UTA-RLDD)** was created by the Vision-Learning-Mining (VLM) Lab for multi-stage drowsiness detection, targeting both severe drowsiness and subtle early-stage micro-expressions.

### Key Statistics
- **Total Size:** 111.3 GB
- **Participants:** 60 healthy adults (over 18 years old; 51 men, 9 women; ages 20–59, mean 25, SD 6)
- **Demographic & Visual Diversity:**
  - Ethnicities: 30 Indo-Aryan and Dravidian, 10 Caucasian, 8 Middle Eastern, 7 East Asian, 5 non-white Hispanic
  - Glasses worn in 21 of 180 videos; considerable facial hair in 72 of 180 videos
  - Self-recorded using personal cell phones or webcams in real-life environments (frame rate < 30 fps, varying resolutions and camera angles, both eyes visible within roughly one arm's length)
- **Videos:** 180 RGB videos (~30 hours total; ~10 minutes per video)
- **Cross-Validation Organization:**
  - Randomly divided into **5 folds** of **12 participants** each (`Fold1`–`Fold5`).
  - Hosted on the official Google Drive as 10 split `.zip` archives (`Fold1_part1.zip` through `Fold5_part2.zip`).

### Official Google Drive Archive Sizes

| Archive | Google Drive File ID | Reported Size |
| :--- | :--- | :--- |
| `Fold1_part1.zip` | `16x8afSOwfbdGAjUbfRFvwGj1ie8Lf5Do` | 12 GB |
| `Fold1_part2.zip` | `1qPoJ06jeznytP_BGJ25hxdQy7eYTTjyk` | 11 GB |
| `Fold2_part1.zip` | `12uVMVLv_kRXzQb4QDdru9RK3G9hzfpPQ` | 11 GB |
| `Fold2_part2.zip` | `1nYGUpqE3x5ZeRLgDeMlUN4K_ccPjM2pe` | 11 GB |
| `Fold3_part1.zip` | `1-JhE5TfkNyr4UbQk6PSkkpI7z-SChkWS` | 12 GB |
| **`Fold3_part2.zip`** | `1LZU5KfJkFMj2pIkGwb3RjHDazoUfxSYQ` | **7.5 GB** *(smallest archive)* |
| `Fold4_part1.zip` | `1IYKdrjvawf90bG_cfeoWA4rZSymllFbD` | 12 GB |
| `Fold4_part2.zip` | `1zJlASBwABBgVSULQLiia0R_Eqar8_B3D` | 13 GB |
| `Fold5_part1.zip` | `16w30wEgcAbaUr4gx9o4sl_2TbIunD5yA` | 10 GB |
| `Fold5_part2.zip` | `1loOQE1-hoNM5dIOjXHI2Ss5NjjoPZcX6` | 12 GB |

### Labels & Class Mapping

Each participant recorded one ~10-minute video per state, self-labeled using the **Karolinska Sleepiness Scale (KSS)**:

| Video Label | UTA-RLDD Class | KSS Reference & Meaning | DriveGuard AI Planned Class |
| :--- | :--- | :--- | :--- |
| `0` | **Alert** | KSS levels 1–3: completely conscious; could easily drive for long hours | `Alert` |
| `5` | **Low Vigilant** | KSS levels 6–7: subtle signs of sleepiness or sleepiness present without effort to stay alert; driving discouraged | `Fatigued` *(or `Low Vigilant`)* |
| `10` | **Drowsy** | KSS levels 8–9: actively trying not to fall asleep | `Drowsy` |

---

## 3. Usage Permissions & Ethical Guidelines

From the official UTA-RLDD website:
- **Purpose:** Academic and research use for drowsiness detection.
- **Face Publication Restriction:** Only **36 out of 60** participants granted permission for their faces to be shown in papers or future publications.
- **Strict Anonymity:** Subject identities are not provided and **must not be revealed** in any way.
- **Evaluation Protocol:** The authors recommend participant-independent evaluation (using separate folds/participants for training and testing so the same person never appears in both splits).
- **Companion Code License:** The authors' baseline code repository on GitHub is released under the MIT License (separate from the video recordings).

---

## 4. Storage Check & Recommended Subset for DriveGuard AI

- **Available Disk Space (Drive `C:`):** **64.69 GB free** (53.43 GB used) — insufficient for the full 111.3 GB dataset.
- **Recommended Manageable Subset:** **`Fold3_part2.zip` (7.5 GB)**
  - Contains multiple participants from Fold 3, each with all three conditions (`0` Alert, `5` Low Vigilant, `10` Drowsy).
  - Requires ~15 GB of temporary free space during extraction (7.5 GB `.zip` + ~7.5 GB extracted videos), dropping back to ~7.5 GB once the `.zip` is removed.
  - Optional expansion later: add **`Fold5_part1.zip` (10 GB)** for cross-fold testing.

---

## 5. Preserving Participant IDs in `data/raw/`

To prevent data leakage during Phase 3 (training & evaluation), extracted files must keep each participant's folder and ID intact inside `data/raw/uta-rldd/`:

```text
data/raw/
└── uta-rldd/
    └── Fold3/                      # Preserves fold origin
        ├── <participant_id_A>/     # e.g., participant ID folder from the archive
        │   ├── 0.<ext>             # Alert
        │   ├── 5.<ext>             # Low Vigilant
        │   └── 10.<ext>            # Drowsy
        ├── <participant_id_B>/
        │   ├── 0.<ext>
        │   ├── 5.<ext>
        │   └── 10.<ext>
        └── ...
```

When we later build the feature table in `data/processed/`, every extracted row will retain `participant_id` so training and test splits are strictly **grouped by participant** (no person's frames appear in both train and test).

---

## 6. Required Citation

All documents, reports, posters, or presentations using UTA-RLDD must cite:

> Reza Ghoddoosian, Marnim Galib, and Vassilis Athitsos. "A Realistic Dataset and Baseline Temporal Model for Early Drowsiness Detection." *Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR) Workshops*, pp. 178–187, 2019. (arXiv:1904.07312)

```bibtex
@inproceedings{ghoddoosian2019realistic,
  title={A Realistic Dataset and Baseline Temporal Model for Early Drowsiness Detection},
  author={Ghoddoosian, Reza and Galib, Marnim and Athitsos, Vassilis},
  booktitle={Proceedings of the IEEE Conference on Computer Vision and Pattern Recognition Workshops},
  pages={0--0},
  year={2019}
}
```
