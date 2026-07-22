# Intelligent Media Processing Pipeline

A Node.js backend for uploading vehicle images, processing them asynchronously, and extracting analysis results including blur detection, brightness analysis, OCR, screenshot detection, metadata extraction, and dimension validation.

**Live API:** <a href="https://intelligent-media-pipeline.onrender.com/">Intelligent Media Processing Pipeline</a>

## Architecture

```
Client ──POST──▶ Upload API ──▶ Multer (file save) ──▶ Validate Image ──▶ Create DB Record ──▶ Enqueue BullMQ Job ──▶ Return processingId
                                                                                                                          │
Client ◀──poll── GET /status ◀─────────────────────────────────────────────── Worker completes ◀── DB updated ◀──────────────┘
```

### Processing Flow

1. Client uploads image via `POST /api/upload`
2. Multer saves file to disk, validates type/size
3. `validateImage` middleware verifies file is a real image via `sharp`
4. Controller creates a MongoDB record with `status: pending`
5. BullMQ job is enqueued
6. Response returns immediately with `processingId`
7. Worker picks up job, sets `status: processing`
8. Worker runs 7 analysis checks in parallel via `Promise.allSettled`
9. Results saved to MongoDB, `status: completed`
10. Client polls `GET /api/status/:id` and fetches `GET /api/results/:id`

### Queue Strategy

- **BullMQ** with Redis for reliable, persistent job queue
- **3 retry attempts** with exponential backoff (2s, 4s, 8s)
- Graceful degradation: if Redis is unavailable, uploads are accepted but processing is queued for when Redis recovers

## Folder Structure

```
src/
├── config/          # Environment config (index.js), DB connection (db.js)
├── controllers/     # Route handlers — thin, delegate to services
│   ├── uploadController.js
│   └── statusController.js
├── middleware/       # Multer upload handling, image validation
│   ├── upload.js
│   └── validateImage.js
├── models/          # Mongoose schemas
│   └── Image.js
├── routes/          # Express route definitions
│   ├── uploadRoutes.js
│   └── statusRoutes.js
├── services/        # Business logic
│   ├── imageAnalysis.js    # All 7 analysis checks
│   └── queueService.js     # BullMQ queue management
├── workers/         # BullMQ consumer
│   └── imageWorker.js
├── utils/           # Logger (Winston), validators (express-validator)
│   ├── logger.js
│   └── validators.js
├── public/          # Minimal web UI
│   └── index.html
├── app.js           # Express app setup
└── server.js        # Entry point (DB, worker, HTTP)
```

## Setup

### Option 1: Local (with cloud MongoDB + Redis)

```bash
npm install
cp .env.example .env
# Edit .env with your MongoDB and Redis connection strings
npm run dev
```

### Option 2: Docker Compose (fully local)

```bash
docker compose up --build
```

This starts the app with local MongoDB and Redis containers — no cloud services needed.

**Services:**
| Service | Port | Description |
|---|---|---|
| app | 5000 | Node.js API + UI |
| mongo | 27017 | MongoDB 7 |
| redis | 6379 | Redis 7 |

## API Documentation

### `POST /api/upload`

Upload an image file (JPEG, PNG, WebP, max 10MB) as `multipart/form-data` with field name `image`.

**Rate limit:** 10 requests per minute per IP.

**Request:**
```bash
curl -X POST http://localhost:5000/api/upload -F "image=@vehicle.jpg"
```

**Response 201:**
```json
{
  "processingId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "pending"
}
```

**Response 400:** File too large, invalid type, or not a valid image.
**Response 429:** Rate limit exceeded.
**Response 503:** Processing queue unavailable.

---

### `GET /api/status/:processingId`

Returns current processing status.

**Request:**
```bash
curl http://localhost:5000/api/status/550e8400-e29b-41d4-a716-446655440000
```

**Response 200:**
```json
{
  "processingId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed"
}
```

Status values: `pending`, `processing`, `completed`, `failed`.

---

### `GET /api/results/:processingId`

Returns full analysis results. Only available after processing completes.

**Response 200:**
```json
{
  "processingId": "550e8400-...",
  "originalFilename": "car.jpg",
  "mimeType": "image/jpeg",
  "size": 1048576,
  "status": "completed",
  "analysis": {
    "blur": { "score": 245.32, "threshold": 100, "pass": true },
    "brightness": { "score": 128, "tooDark": false, "tooBright": false },
    "dimensions": { "width": 1920, "height": 1080, "pass": true },
    "ocrText": "KA19AB1234",
    "vehicleNumber": "KA19AB1234",
    "vehicleNumberValid": true,
    "metadata": {
      "format": "jpeg",
      "hasExif": true,
      "camera": "Canon",
      "software": null,
      "gps": true,
      "orientation": 1,
      "density": 72,
      "hasAlpha": false
    },
    "screenshot": {
      "score": 10,
      "isScreenshot": false,
      "reasons": {
        "commonDimensions": false,
        "desktopAspectRatio": false,
        "editingSoftwareDetected": false,
        "noGpsData": false,
        "noExifData": false
      }
    },
    "tamperingScore": null,
    "confidence": null
  },
  "createdAt": "2026-07-21T10:00:00.000Z",
  "updatedAt": "2026-07-21T10:00:15.000Z"
}
```

**Response 400** if image is still pending/processing.
**Response 404** if image not found.

---

### `GET /api/results/:processingId/errors`

Returns failure reason if processing failed.

**Response 200:**
```json
{
  "processingId": "...",
  "status": "failed",
  "failureReason": "Tesseract OCR failed: ..."
}
```

## Image Analysis (7 Checks)

| # | Check | Method | Output |
|---|---|---|---|
| 1 | **Blur Detection** | Variance of Laplacian (sharp convolution) | score, threshold (100), pass/fail |
| 2 | **Brightness** | Mean pixel intensity (0-255) | score, tooDark (<50), tooBright (>200) |
| 3 | **OCR Extraction** | Tesseract.js | ocrText (raw extracted text) |
| 4 | **Vehicle Number Validation** | Indian plate regex `[A-Z]{2}[0-9]{1,2}[A-Z]{1,2}[0-9]{3,4}` | vehicleNumber, valid (true/false) |
| 5 | **Image Dimensions** | sharp metadata | width, height, pass/fail (min 800x600) |
| 6 | **Metadata/EXIF Analysis** | sharp metadata extraction | format, hasExif, camera, software, gps, orientation, density |
| 7 | **Screenshot Detection** | Heuristic scoring (dimensions, aspect ratio, metadata) | score (0-100), isScreenshot, reasons breakdown |

### Screenshot Detection Scoring

| Factor | Points |
|---|---|
| Common screenshot dimensions (1920x1080, 1366x768, etc.) | +30 |
| Desktop aspect ratio (16:9, 16:10, 4:3) | +20 |
| Editing software detected in metadata | +30 |
| No GPS data in EXIF | +10 |
| No EXIF data at all | +10 |

**Threshold:** Score >= 40 = screenshot detected.

## Tech Stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js + Express | Specified in requirements |
| Database | MongoDB + Mongoose | Flexible schema for nested analysis results |
| Queue | BullMQ (Redis) | Reliable, persistent job queue with retries |
| Image Processing | sharp | Portable, fast, no native build issues (vs OpenCV) |
| OCR | Tesseract.js | Pure JS, runs locally, no API costs |
| Validation | express-validator | Declarative, composable |
| Logging | Winston | Structured JSON, configurable levels |
| File Uploads | Multer | Standard, disk storage with validation |
| Rate Limiting | express-rate-limit | Simple per-IP limiting |
| UI | Vanilla HTML/JS | No framework overhead for a simple upload form |

## Design Decisions

### sharp over OpenCV

OpenCV4NodeJS requires native compilation and is brittle across platforms (Windows, Linux, macOS). `sharp` provides:
- Laplacian convolution for blur detection
- Raw pixel access for brightness analysis
- Metadata extraction for dimensions and EXIF
- Works cross-platform without native build tools

**Trade-off:** No advanced CV features (contour detection, feature matching, template matching). Acceptable for heuristic-based analysis.

### Same-process Worker

The BullMQ worker runs in the same Node process for simplicity. In production, extract to a separate process for:
- Independent scaling
- Crash isolation
- Different resource requirements (OCR is CPU/memory intensive)

### Promise.allSettled over Promise.all

If one analysis step fails (e.g., OCR on a corrupted image), others still complete. Partial results are better than no results. Each failure is logged individually.

### Local Filesystem Storage

Images stored on disk for simplicity. For production:
- Use S3/GCS with signed URLs
- Add thumbnail generation
- Implement cleanup policy for old files

## What I Simplified

1. **No duplicate detection** — Would require perceptual hashing (pHash) to compare images. Doable with sharp but adds storage/comparison complexity.
2. **No photo-of-photo detection** — Would need moiré pattern analysis or border detection heuristics. Complex for marginal benefit.
3. **No tampering detection** — Would require ELA (Error Level Analysis). Reserved for future iteration.
4. **No authentication** — Focus is on backend architecture, not access control.
5. **Same-process worker** — Production would separate worker into its own process.

## What I Would Improve With More Time

1. **Perceptual hashing** for duplicate detection across uploads
2. **ELA-based tampering detection**
3. **Worker as separate process** with independent scaling
4. **S3/GCS storage** with signed URLs
5. **WebSocket/SSE** for real-time status updates instead of polling
6. **Pagination** for listing all processed images
7. **Batch processing** for multiple images
8. **Confidence scoring** that aggregates all checks into a single quality score
9. **A/B testing** different thresholds to find optimal values

## AI Usage Disclosure

### Where AI was used
- **Code generation:** AI (OpenCode/Claude) generated initial scaffolding, controller logic, service functions, and worker setup
- **Architecture discussions:** AI helped reason about trade-offs between sharp vs OpenCV, BullMQ vs alternatives, same-process vs separate worker
- **Bug identification:** AI reviewed code and identified issues (orphaned files on queue failure, missing 404 handler, TLS requirement for Upstash Redis, Promise.all partial failure)
- **README generation:** AI helped structure documentation

### What AI got wrong
- **Initial MongoDB connection string:** AI initially used the SRV connection string which failed on the local machine due to DNS limitations. Needed the standard connection string format.
- **Redis TLS:** AI initially didn't include TLS for Upstash Redis connections, which caused connection failures. Fixed after debugging.
- **sharp install scripts:** npm blocked sharp's postinstall scripts, requiring manual approval.

### How I validated AI-generated code
- **Manual testing:** Uploaded real vehicle images and verified all 7 analysis checks produce reasonable output
- **Endpoint testing:** Tested all API endpoints (upload, status, results, errors) with curl
- **Error path testing:** Verified file cleanup on queue failure, 404 handling, rate limiting
- **Code review:** Read through every file to understand the logic and ensure it matches the requirements

## Assumptions

1. Images are vehicle-related but may contain any content (OCR processes all detected text)
2. Indian vehicle number plates follow the format: 2 letters + 1-2 digits + 1-2 letters + 3-4 digits (e.g., KA19AB1234)
3. Minimum acceptable image dimensions are 800x600 pixels
4. Images without EXIF data are not necessarily suspicious (phones often strip EXIF)
5. Screenshot detection is heuristic-based — false positives are acceptable
6. The system processes one image at a time per worker (sequential job processing)
7. MongoDB and Redis are expected to be running (locally or via Docker Compose)
