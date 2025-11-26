# TikTok-like Video Streaming System

A high-performance, full-stack short video streaming application built with Next.js 14 and Node.js. This system features infinite vertical scrolling, custom MSE (Media Source Extensions) video playback, and a dedicated video processing pipeline.

## 🚀 Features

- **Infinite Feed**: Smooth, TikTok-style vertical scrolling using virtualized lists.
- **Custom Video Player**: Built on `xgplayer` with a custom MSE controller for granular buffer management.
- **Smart Preloading**: Prefetches next videos in the feed for instant playback (0ms start time).
- **Video Processing**: FFmpeg pipeline that chunks videos into HLS-compatible fMP4 segments.
- **Dynamic Resolution**: Support for multiple resolutions (480p, 720p, 1080p).
- **Resilient Streaming**: Automatic retry logic and range request fallbacks.

## 🛠 Tech Stack

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS, xgplayer.
- **Backend**: Node.js, Fastify, FFmpeg.
- **Storage**: Local filesystem (simulating S3).

## 📦 Installation & Setup

### Prerequisites
- Node.js 18+
- FFmpeg (The backend will attempt to use `@ffmpeg-installer/ffmpeg`, but having system ffmpeg is recommended).

### 1. Backend Setup
```bash
cd backend
npm install
node server.js
```
The server runs on `http://localhost:3001`.

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
The app runs on `http://localhost:3000`.

## 🏃‍♂️ Usage Guide

1.  **Start both servers** (Backend and Frontend).
2.  **Process a Video**:
    *   Place an MP4 file (e.g., `video.mp4`) in `backend/videos/`.
    *   Run the processing trigger:
        ```bash
        curl -X POST http://localhost:3001/process/video
        ```
    *   Wait for the log `Finished processing video`.
3.  **Open the App**:
    *   Navigate to `http://localhost:3000`.
    *   Scroll through the feed!

## 📐 Architecture

The system uses a **Segmented Delivery** approach:
1.  **Upload**: Videos are transcoded and split into 4-second chunks (`.m4s`).
2.  **Feed**: The frontend fetches a JSON feed of available videos.
3.  **Playback**: The player fetches the `init.mp4` header and then sequentially downloads `segment_N.m4s` chunks, appending them to the browser's `SourceBuffer` via MSE.

## 📂 Project Structure

```
.
├── backend/
│   ├── processed/       # Transcoded video segments
│   ├── videos/          # Raw uploads
│   ├── services/        # FFmpeg logic
│   └── server.js        # API Entrypoint
└── frontend/
    ├── app/             # Next.js App Router
    ├── components/      # React Components (MSEPlayer, VideoFeed)
    └── lib/             # API Client
```
