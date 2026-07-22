# Intelligent Media Processing Backend — Submission

**Assignment:** Backend + AI Engineering Placement  
**Deadline:** 22/07/2026, 5:00 PM  

---

## 1. Deployed Link

**https://intelligent-media-pipeline.onrender.com**

> Hosted on Render free tier. First request after idle takes ~30s to wake up.

---

## 2. GitHub Repository Link

**https://github.com/Prajnamu2005/intelligent-media-pipeline**

---

## 3. Test Results

### Image 1 — `image_1.jpeg`

| Check | Result | Details |
|-------|--------|---------|
| Blur Detection | **PASS** (Sharp) | Score: 629.22 / Threshold: 100 |
| Brightness | **PASS** (Normal) | Score: 118 (healthy range: 50-200) |
| Dimensions | **FLAG** | 720 x 1280 (below 800x600 minimum) |
| Vehicle Plate | **INFO** | Not detected |
| Duplicate | **PASS** (Unique) | No matching images found |
| Screenshot | **PASS** (Not detected) | Score: 10 / 100 |
| Tampering | **PASS** (Clean) | Score: 15 / 100 |
| Metadata | **INFO** | Format: JPEG \| GPS: Not found \| EXIF: Missing \| DPI: 72 |
| **Confidence Score** | **85 / 100** | Quality: Moderate |

**Deductions:**
- Low resolution (-10)
- EXIF missing (-5)

---

### Image 2 — `image_2.jpeg`

| Check | Result | Details |
|-------|--------|---------|
| Blur Detection | **PASS** (Sharp) | Score: 603.5 / Threshold: 100 |
| Brightness | **PASS** (Normal) | Score: 125 (healthy range: 50-200) |
| Dimensions | **PASS** | 960 x 1280 (meets 800x600 minimum) |
| Vehicle Plate | **WARN** | EA4A909 (does not match Indian state code format) |
| Duplicate | **PASS** (Unique) | No matching images found |
| Screenshot | **PASS** (Not detected) | Score: 10 / 100 |
| Tampering | **PASS** (Clean) | Score: 15 / 100 |
| Metadata | **INFO** | Format: JPEG \| GPS: 13.1050115, 80.2514811 \| Location: Perambur, Chennai, Tamil Nadu, India \| EXIF: Missing \| DPI: 72 |
| **Confidence Score** | **85 / 100** | Quality: Moderate |

**Deductions:**
- Invalid plate format (-5)
- EXIF missing (-5)

**Notable:** GPS coordinates extracted from OCR text, reverse-geocoded to Perambur, Chennai, Tamil Nadu, India.

---

### Image 3 — `image_3.jpeg`

| Check | Result | Details |
|-------|--------|---------|
| Blur Detection | **PASS** (Sharp) | Score: 237.87 / Threshold: 100 |
| Brightness | **PASS** (Normal) | Score: 108 (healthy range: 50-200) |
| Dimensions | **FLAG** | 720 x 1280 (below 800x600 minimum) |
| Vehicle Plate | **WARN** | TB4SEI078 (does not match Indian state code format) |
| Duplicate | **PASS** (Unique) | No matching images found |
| Screenshot | **PASS** (Not detected) | Score: 10 / 100 |
| Tampering | **PASS** (Clean) | Score: 15 / 100 |
| Metadata | **INFO** | Format: JPEG \| GPS: Not found \| EXIF: Missing \| DPI: 72 |
| **Confidence Score** | **80 / 100** | Quality: Moderate |

**Deductions:**
- Low resolution (-10)
- Invalid plate format (-5)
- EXIF missing (-5)

---

## 4. Architecture Overview

### Issue Types Covered (All 6 from spec)

| # | Issue Type | Implementation |
|---|-----------|----------------|
| 1 | Blurry image | Laplacian variance via sharp convolution (threshold: 100) |
| 2 | Low light | Mean pixel brightness analysis (healthy: 50-200) |
| 3 | Duplicate image | Perceptual hashing (imghash) + Hamming distance comparison (>85% match) |
| 4 | Screenshot / photo-of-photo | Heuristic scoring: common desktop dimensions, aspect ratio, editing software, EXIF/GPS absence |
| 5 | Edited / tampered-looking | Metadata heuristics: editing software detection, EXIF stripping, unusual DPI, alpha channel anomalies |
| 6 | Invalid vehicle number | Tesseract.js OCR + regex validation against Indian state code plate format |

### Tech Stack

- **Runtime:** Node.js + Express.js
- **Database:** MongoDB Atlas (cloud)
- **Queue:** BullMQ + Upstash Redis (with inline fallback for deployment)
- **Image Processing:** sharp (blur, brightness, dimensions, metadata)
- **OCR:** Tesseract.js v5
- **Duplicate Detection:** imghash (perceptual hashing)
- **Rate Limiting:** express-rate-limit (10 requests/min)
- **Deployment:** Render (free tier)

### Analysis Pipeline

```
Upload → Validate (sharp) → Store to Disk → Enqueue (BullMQ) → Worker Processes:
  ├── Blur Detection (Laplacian variance)
  ├── Brightness Analysis (mean pixel intensity)
  ├── Dimension Check (min 800x600)
  ├── OCR Text Extraction (Tesseract.js)
  │   ├── Vehicle Plate Validation (regex + Indian state codes)
  │   └── GPS Coordinate Extraction (regex from OCR text)
  ├── Screenshot Detection (heuristic rules)
  ├── Duplicate Detection (perceptual hashing)
  ├── Tampering Detection (metadata heuristics)
  ├── Metadata Extraction (format, EXIF, camera, software, GPS)
  └── Confidence Score Aggregation (100 - deductions)
```

---

## 5. AI Usage Disclosure

**No pre-trained ML models are used.** All analysis is implemented through rule-based algorithms and traditional computer vision techniques:

- **Tesseract.js** — General-purpose OCR engine (not fine-tuned). Used to extract text from images, which is then parsed with regex for plate validation and GPS extraction.
- **Laplacian Variance** — Standard edge-detection method for blur measurement.
- **Perceptual Hashing (pHash)** — Industry-standard technique for near-duplicate image detection.
- **Heuristic Rules** — Screenshot and tampering detection use domain-specific rules (dimensions, aspect ratios, metadata patterns) rather than trained classifiers.

---

## 6. Assumptions & Trade-offs

### Assumptions
1. Vehicle license plates follow the Indian format (2-letter state code + numbers + letters + numbers)
2. Images are primarily vehicle-related or related content
3. GPS coordinates, if present, are in decimal degrees format
4. A single Render instance is sufficient for the expected load

### Trade-offs
1. **sharp vs OpenCV** — Used sharp instead of OpenCV for better portability across environments (no native dependencies). Trade-off: fewer built-in CV functions.
2. **Tesseract.js for OCR** — General-purpose OCR, not specialized for license plates. Trade-off: lower plate detection accuracy but no additional ML dependencies.
3. **Heuristic-based detection** — Screenshot/tampering detection uses rules instead of trained models. Trade-off: less accurate but fully explainable, no training data needed.
4. **Inline + Queue architecture** — BullMQ queue for architecture requirement with inline fallback for Render free tier compatibility. Trade-off: slight redundancy but ensures reliability.
5. **Free tier deployment** — Render free tier has 512MB RAM and spins down after inactivity. Trade-off: slower cold starts but zero cost.

---

## 7. Running Locally

```bash
git clone https://github.com/Prajnamu2005/intelligent-media-pipeline.git
cd intelligent-media-pipeline
cp .env.example .env
# Edit .env with your MongoDB and Redis credentials
npm install
npm start
# Open http://localhost:5000
```

---

## 8. API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/upload` | Upload image for analysis |
| GET | `/api/status/:id` | Check processing status |
| GET | `/api/results/:id` | Get full analysis results |
| GET | `/api/results/:id/errors` | Get error details if failed |
| GET | `/api/health` | Health check |
