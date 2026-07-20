# Intelligent Media Processing Backend

A Node.js backend for uploading vehicle images, processing them asynchronously, and extracting analysis results including blur detection, brightness, OCR, and dimension validation.

## Architecture

```
Client ──POST──▶ Upload API ──▶ Save Image ──▶ Create DB Record ──▶ Enqueue Job ──▶ Return processingId
Client ◀───poll── GET /status ──...──▶ Worker completes ──▶ DB updated ──▶ Client GET /results
```

The system uses a producer-consumer pattern:

- **Producer**: Express API receives uploads, persists metadata to MongoDB, and enqueues a BullMQ job.
- **Consumer**: A BullMQ worker picks up jobs, processes images (sharp + Tesseract), and writes results back to MongoDB.
- **Concurrency**: Analysis steps run in parallel using `Promise.all` where possible.

## Folder Structure

```
src/
├── config/          # Environment config, DB connection
├── controllers/     # Route handlers (thin, delegate to services)
├── middleware/      # Multer upload handling with validation
├── models/         # Mongoose schemas (Image)
├── routes/         # Express route definitions
├── services/       # Business logic (image analysis, queue)
├── workers/        # BullMQ consumer worker
├── utils/          # Logger, validators
├── app.js          # Express app setup
└── server.js       # Entry point (DB, worker, HTTP)
```

## Prerequisites

- **Node.js** >= 18
- **MongoDB** running on `localhost:27017`
- **Redis** running on `localhost:6379`

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

The server starts on port 5000 (configurable via `PORT` in `.env`).

## API

### `POST /api/upload`

Upload an image file (JPEG, PNG, WebP, max 10MB) as `multipart/form-data` with field name `image`.

**Response 201:**
```json
{
  "processingId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "pending"
}
```

### `GET /api/status/:processingId`

**Response 200:**
```json
{
  "processingId": "550e8400-...",
  "status": "completed"
}
```

Status values: `pending`, `processing`, `completed`, `failed`.

### `GET /api/results/:processingId`

Returns full analysis. Only available after processing completes.

**Response 200:**
```json
{
  "processingId": "...",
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
    "tamperingScore": null,
    "confidence": null
  },
  "createdAt": "...",
  "updatedAt": "..."
}
```

**Response 400** if image is still pending/processing.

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

## Image Analysis

| Check | Method | Threshold |
|---|---|---|
| Blur | Variance of Laplacian (sharp convolution) | < 100 = blurry |
| Brightness | Mean pixel intensity (0-255) | < 50 = too dark, > 200 = too bright |
| OCR | Tesseract.js → Indian plate regex `[A-Z]{2}[0-9]{1,2}[A-Z]{1,2}[0-9]{3,4}` | Match = valid |
| Dimensions | sharp metadata | < 800×600 = fail |

## Tech Stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js + Express | Specified |
| Database | MongoDB + Mongoose | Flexible schema for analysis results |
| Queue | BullMQ (Redis) | Reliable, persistent job queue |
| Image processing | sharp | Portable, fast, no native build issues |
| OCR | Tesseract.js | Pure JS, works cross-platform |
| Validation | express-validator | Declarative, composable |
| Logging | Winston | Structured JSON, levels, transports |
| File uploads | Multer | Standard, disk storage |

## Trade-offs

1. **sharp over OpenCV**: OpenCV4NodeJS requires native compilation and is brittle across platforms. sharp provides edge detection via convolution and pixel-level access, sufficient for blur/brightness/dimension analysis. Trade-off: no advanced CV features (contour detection, feature matching).

2. **Same-process worker**: The BullMQ worker runs in the same Node process for simplicity. In production, extract it to a separate process for independent scaling and fault isolation.

3. **Polling over WebSockets**: Status polling is simpler to implement and reason about. For a real-time dashboard, add Socket.IO or SSE.

4. **Local filesystem storage**: Images are stored on disk. For production, use S3/GCS with signed URLs.

5. **Synchronous MongoDB writes**: Each analysis step writes to MongoDB. For higher throughput, batch writes or use a separate write queue.

6. **Tesseract.js over cloud OCR**: Tesseract.js runs locally (no API costs, no data leaves the server) but is slower and less accurate than Google Vision / AWS Rekognition.

## Future Improvements

- Docker Compose for one-command setup
- Worker as a separate process (independent scaling)
- Duplicate detection (perceptual hashing with sharp)
- Metadata inspection (EXIF extraction)
- Tampering detection (ELA — Error Level Analysis)
- Retry mechanism with exponential backoff for failed jobs
- Rate limiting on upload endpoint
- Image compression/thumbnail generation
- Pagination for listing all images
- Authentication and API keys

## AI Usage Disclosure

This codebase was developed collaboratively. AI assistance (OpenCode / Claude) was used for:

- Code generation and scaffolding
- Architecture discussions and trade-off analysis
- Code review and bug identification
- README generation

All AI-generated code was reviewed, tested, and validated by a human engineer.
