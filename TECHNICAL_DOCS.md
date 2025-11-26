# Video Streaming System: Technical Documentation & Data Flow

## 1. System Overview

This document details the architecture and data flow of a high-performance, TikTok-like short video streaming system. The system is designed for low-latency playback, instant start times, and smooth vertical scrolling.

### Core Components

*   **Frontend (Client)**:
    *   **Framework**: Next.js 14 (App Router) for server-side rendering of the app shell and client-side hydration of the interactive feed.
    *   **Player Engine**: `xgplayer` wrapped with a custom Media Source Extensions (MSE) controller.
    *   **State Management**: React State for feed virtualization and active video tracking.
*   **Backend (Server)**:
    *   **API Layer**: Node.js (Fastify) serving REST endpoints.
    *   **Video Processing**: FFmpeg pipeline that transcodes and segments raw MP4 files into fMP4 (Fragmented MP4) chunks.
    *   **Storage**: Local filesystem (simulating Object Storage/S3) storing processed segments and playlists.

### High-Level Architecture

```mermaid
graph TD
    User[User Device]
    CDN[CDN / Edge Cache]
    LB[Load Balancer]
    API[Node.js API Service]
    Worker[FFmpeg Worker]
    Storage[Object Storage / Disk]

    User -->|1. Get Feed| CDN
    CDN -->|Cache Miss| LB
    LB --> API
    
    User -->|2. Get Metadata| API
    API -->|Read Meta| Storage
    
    User -->|3. Stream Segments| CDN
    CDN -->|Cache Miss| API
    API -->|Read Chunk| Storage
    
    subgraph "Ingestion Pipeline"
        Upload[Upload] --> API
        API -->|Job| Worker
        Worker -->|Transcode & Segment| Storage
    end
```

---

## 2. Step-by-Step Video Streaming Flow

This section details the exact lifecycle of a video playback session, from the user opening the feed to the video playing and scrolling to the next one.

### Sequence Diagram: Playback Initiation

```mermaid
sequenceDiagram
    participant Client as Next.js Client
    participant Player as MSE Controller
    participant API as Backend API
    participant Storage as Video Storage

    Note over Client: User opens /feed
    Client->>API: GET /feed
    API-->>Client: JSON { items: [vid1, vid2...] }
    
    Note over Client: Render VideoFeed
    Client->>Player: Initialize Player (vid1)
    
    activate Player
    Player->>API: GET /video/vid1/meta
    API-->>Player: JSON { totalSegments: 10, duration: 40s }
    
    Player->>Player: Create MediaSource & SourceBuffer
    
    par Buffer Initial Segments
        Player->>API: GET /video/vid1/segment/init
        API->>Storage: Read init.mp4
        Storage-->>API: Stream bytes
        API-->>Player: init.mp4 (Header)
        Player->>Player: sourceBuffer.appendBuffer(init)
        
        Player->>API: GET /video/vid1/segment/0
        API-->>Player: segment_0.m4s
        Player->>Player: sourceBuffer.appendBuffer(seg0)
    end
    
    Player->>Client: Ready to Play
    Client->>Player: .play()
    deactivate Player
```

### Detailed Data Flow

#### Phase 1: Feed Initialization
1.  **Feed Request**: The client requests `/feed`. The server scans the available processed videos and returns a lightweight JSON list containing Video IDs, Titles, and basic metadata (aspect ratio, poster image URL).
2.  **Virtualization**: The `VideoFeed` component renders a virtual list. Only the currently visible video and its immediate neighbors (previous/next) are rendered in the DOM to conserve memory.

#### Phase 2: Player Setup (The "Active" Video)
1.  **Component Mount**: The `MSEPlayer` component mounts for the active video.
2.  **MediaSource Creation**: A `MediaSource` object is created and attached to the `<video>` element via `URL.createObjectURL()`.
3.  **SourceOpen**: When the `sourceopen` event fires, a `SourceBuffer` is created.
    *   *Codec Negotiation*: The codec string (e.g., `video/mp4; codecs="avc1.64001f, mp4a.40.2"`) is critical here. It must match the encoding output of the FFmpeg job.

#### Phase 3: Buffering & Playback
1.  **Segment Queueing**: The player maintains a queue of segments to load (e.g., `[init, 0, 1, 2]`).
2.  **Sequential Loading**:
    *   **Init Segment**: The `init.mp4` (moov atom) is fetched first. It contains no video data but defines the timescale, tracks, and duration.
    *   **Media Segments**: `segment_0.m4s`, `segment_1.m4s`, etc., are fetched sequentially.
3.  **Appending**: As each chunk arrives, it is appended to the `SourceBuffer`.
    *   *Flow Control*: The player waits for `updateend` event on the buffer before appending the next chunk to prevent `QuotaExceededError`.
4.  **Playback Start**: Once `segment_0` is buffered, the video is ready to play. If the user is viewing this video, `video.play()` is called.

#### Phase 4: Preloading & Scroll Optimization
1.  **Prefetching**: While `vid1` is playing, the `VideoFeed` component identifies `vid2` as the "next" video.
2.  **Background Loading**: A separate, hidden `MSEPlayer` or a standalone loader begins fetching `vid2`'s `init.mp4` and `segment_0.m4s`.
3.  **Instant Switch**: When the user scrolls to `vid2`:
    *   The preloaded buffer is already ready.
    *   `vid1` is paused.
    *   `vid2` starts playing immediately (0ms latency perception).

#### Phase 5: Garbage Collection & Cleanup
1.  **Buffer Eviction**: Browsers automatically handle some buffer eviction, but for long sessions, the custom controller should manually remove played ranges (e.g., `sourceBuffer.remove(0, currentTime - 30)`) to free up memory.
2.  **DOM Cleanup**: As videos scroll far out of view, their components are unmounted. The `MediaSource` is closed, and `URL.revokeObjectURL()` is called to prevent memory leaks.

---

## 3. Backend Workflow & Processing

### Video Ingestion Pipeline

The backend is responsible for transforming raw user uploads into stream-ready chunks.

1.  **Upload**: User POSTs a video file (e.g., `raw_video.mp4`).
2.  **Validation**: Server checks mime-type and file integrity.
3.  **Job Queue**: The processing task is added to a queue (in-memory for this demo, Redis/BullMQ in production).
4.  **FFmpeg Processing**:
    *   **Command**:
        ```bash
        ffmpeg -i input.mp4 \
          -c:v libx264 -g 48 -sc_threshold 0 \
          -f hls -hls_time 4 -hls_playlist_type vod \
          -hls_segment_type fmp4 \
          -hls_segment_filename segment_%d.m4s \
          output.m3u8
        ```
    *   **Key Parameters**:
        *   `-g 48`: Sets Group of Pictures (GOP) size. At 24fps, this means a keyframe every 2 seconds. This is crucial for seeking and precise segmentation.
        *   `-sc_threshold 0`: Disables scene cut detection. This forces FFmpeg to strictly adhere to the GOP size, ensuring segments are exactly equal in duration (predictable fetching).
        *   `-hls_segment_type fmp4`: Generates Fragmented MP4s instead of legacy MPEG-TS. fMP4 is more efficient for modern browsers and MSE.

### API Endpoints

| Endpoint | Method | Purpose | Response |
| :--- | :--- | :--- | :--- |
| `/feed` | GET | List available videos | `[{ id, title, duration, ... }]` |
| `/video/:id/meta` | GET | Technical metadata | `{ totalSegments, segmentDuration, codecs }` |
| `/video/:id/segment/:idx` | GET | Binary video chunk | `video/mp4` binary stream |
| `/video/:id/stream` | GET | Fallback stream | Standard HTTP Range response |

### Caching Strategy

*   **Segments (`*.m4s`)**: These are **immutable**. Once generated, `segment_0.m4s` for a specific video version never changes.
    *   *Header*: `Cache-Control: public, max-age=31536000, immutable`
    *   *CDN*: Can be cached permanently at the Edge.
*   **Feed (`/feed`)**: Highly dynamic.
    *   *Header*: `Cache-Control: no-cache` or short `max-age` (e.g., 60s).
*   **Metadata (`/meta`)**: Semi-static.
    *   *Header*: `Cache-Control: public, max-age=3600`.

---

## 4. Error Handling & Resilience

### Network Failures
*   **Retry Logic**: If a segment fetch fails (5xx or Network Error), the client retries 3 times with exponential backoff (e.g., 500ms, 1s, 2s).
*   **Quality Downgrade** (ABR): If high-quality segments fail or load too slowly, the player switches to requesting segments from a lower resolution track (e.g., `720p` -> `480p`). *Note: This requires the backend to process multiple resolution renditions.*

### Missing Segments
*   If a specific segment (e.g., `segment_5`) returns 404, the player attempts to skip to `segment_6` and seek the video head forward, rather than stalling indefinitely.

### Browser Constraints
*   **Autoplay Policy**: Browsers block autoplay with sound. The player defaults to `muted=true` to ensure autoplay works on scroll. A UI toggle allows the user to unmute.
