# Cloud Image Studio

A web application for **manipulating digital content (images)**, built on **Amazon
Web Services**. It was made to satisfy a university assignment that requires
demonstrating four cloud concepts: **virtual machines, cloud storage,
containerization, and cloud computing.**

Upload an image and apply transforms (resize, rotate, grayscale, blur,
flip/flop, watermark, format conversion) and download the result. Originals and
results live in S3; the editing runs in a Docker container on an EC2 virtual
machine; a Lambda function auto-generates thumbnails on every upload.

**Login is optional.** Anyone can use the editor as a **guest** — their images
work for the session but aren't remembered after a reload. **Sign in** (or
register) and your uploads are saved to your account in MongoDB and reappear
next time. Each account only ever sees its own images.

Auth is JWT stored in an **httpOnly cookie**, so image `<img>`/download requests
stay authenticated without exposing the token to JavaScript. Guests get the same
ownership isolation via an anonymous signed session cookie — no account, no DB
record.

---

## How the four required concepts are covered

| Required concept | Implemented with | Where |
|---|---|---|
| **Virtual machines** | An **EC2** instance is the host that runs the app | [infra/aws-setup.md](infra/aws-setup.md) |
| **Cloud storage** | **S3** bucket stores originals (`uploads/`), edits (`processed/`), thumbnails (`thumbnails/`) | [backend/src/s3.js](backend/src/s3.js) |
| **Containerization** | App is packaged as **Docker** images, stored in **ECR**, run with docker-compose | [backend/Dockerfile](backend/Dockerfile), [frontend/Dockerfile](frontend/Dockerfile) |
| **Cloud computing** | Two compute models: container compute on EC2 **+** a serverless **Lambda** triggered by S3 events | [lambda/index.mjs](lambda/index.mjs) |
| _+ Persistence (bonus)_ | **MongoDB** stores users + per-user image metadata | [backend/src/models/](backend/src/models/) |
| _+ Auth (bonus)_ | JWT-in-cookie register/login; per-user image isolation | [backend/src/auth.js](backend/src/auth.js) |

## Architecture

```
                         ┌──────────────────────────── EC2 instance (Virtual Machine) ───────────────────────────┐
   Browser               │                                                                                        │
   (React SPA) ──────────┼──▶  frontend container (nginx)  ──/api──▶  backend container (Express + sharp)         │
                         │        serves the built UI                    │        ▲                               │
                         └───────────────────────────────────────────────┼────────┼───────────────────────────────┘
                                                                          │        │
                                                            put/get/list  │        │ get bytes
                                                                          ▼        │
                                                    ┌─────────────────── Amazon S3 ─────────────────┐
                                                    │  uploads/    processed/    thumbnails/         │
                                                    └───────────────────┬────────────────────────────┘
                                                                        │ ObjectCreated event (uploads/)
                                                                        ▼
                                                              AWS Lambda (serverless)
                                                            makes a 240px thumbnail → thumbnails/
```

- **Interactive edits** (the operations you pick in the UI) run in the **backend
  container on EC2** — that's VM + container + cloud-storage working together.
- **Thumbnails** are produced by **Lambda**, with no server involved — the
  serverless side of "cloud computing", triggered automatically by S3.
- **MongoDB** (a container on the same EC2 host, or Atlas) holds the user
  accounts and the metadata for every uploaded/processed image. Listing and
  ownership checks are driven by the DB, not by scanning the bucket.

## Project layout

```
.
├── backend/          Express API
│   ├── src/
│   │   ├── config.js · db.js · s3.js · image.js · auth.js · index.js
│   │   ├── models/   User, Image (Mongoose)
│   │   └── routes/   auth.js (register/login/me) · images.js (per-user, protected)
│   └── Dockerfile
├── frontend/         React (Vite) UI (Login + Studio) + nginx Dockerfile
├── lambda/           S3-triggered thumbnail function + build script
├── infra/
│   ├── aws-setup.md            step-by-step AWS deployment (the graded part)
│   └── docker-compose.prod.yml runs on EC2, pulls from ECR + bundles MongoDB
└── docker-compose.yml          run everything locally (LocalStack + MongoDB)
```

---

## Run it locally

### Option A — everything in Docker (recommended, mirrors EC2)

Uses LocalStack as a stand-in for S3, so **no AWS account needed**.

```bash
docker compose up --build
```

- UI: http://localhost:8081
- API health: http://localhost:8080/api/health

### Option B — native dev with hot reload

Start the dependencies (S3 stand-in + database) in containers:

```bash
docker compose up localstack createbucket mongo
```

Terminal 1 (backend):

```bash
cd backend
cp .env.example .env          # uncomment the S3_ENDPOINT / test-cred block
                              # (MONGO_URI already defaults to localhost:27017)
npm install
npm run dev
```

Terminal 2 (frontend):

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173, proxies /api → :8080
```

---

## Deploy to AWS

Full walkthrough — create the S3 bucket, push images to ECR, launch the EC2
instance, run the containers, and wire up the Lambda trigger:

👉 **[infra/aws-setup.md](infra/aws-setup.md)**

## API reference

The `/api/images*` and `/api/file` routes work for both logged-in users and
guests (a guest session cookie is issued automatically). 👤 = logged-in only.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | liveness probe |
| `POST` | `/api/auth/register` | `{ email, password }` → create account, set cookie |
| `POST` | `/api/auth/login` | `{ email, password }` → set cookie |
| `POST` | `/api/auth/logout` | clear cookie |
| `GET` | `/api/auth/me` | 👤 current user (401 if guest) |
| `GET` | `/api/images` | list uploads — saved gallery for users, `[]` for guests |
| `POST` | `/api/images` | upload (`multipart/form-data`, field `file`); persisted only 👤 |
| `POST` | `/api/images/process` | `{ key, operations }` → store + return result |
| `GET` | `/api/file?key=…` | stream one of your own S3 objects (display/download) |
| `DELETE` | `/api/images?key=…` | delete one of your own objects |

`operations` example:

```json
{
  "resize": { "width": 800, "fit": "inside" },
  "rotate": 90,
  "grayscale": true,
  "blur": 4,
  "watermark": "© 2026",
  "format": "webp"
}
```
