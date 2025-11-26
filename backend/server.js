const fastify = require('fastify')({ logger: true });
const path = require('path');
const fs = require('fs-extra');
const cors = require('@fastify/cors');
const multipart = require('@fastify/multipart');
const { processVideo, getVideoMetadata } = require('./services/video-processor');
const { pipeline } = require('stream/promises');

fastify.register(cors, {
  origin: '*' // Allow all for demo
});

fastify.register(multipart, {
  limits: {
    fieldNameSize: 100, // Max field name size in bytes
    fieldSize: 100,     // Max field value size in bytes
    fields: 10,         // Max number of non-file fields
    fileSize: 500 * 1024 * 1024, // 500MB limit
    files: 1,           // Max number of file fields
    headerPairs: 2000   // Max number of header key=>value pairs
  }
});

// Directories
const UPLOAD_DIR = path.join(__dirname, 'videos');
const PROCESSED_DIR = path.join(__dirname, 'processed');

// Ensure dirs exist
fs.ensureDirSync(UPLOAD_DIR);
fs.ensureDirSync(PROCESSED_DIR);

// --- Routes ---

// 1. Feed Endpoint
fastify.get('/feed', async (request, reply) => {
  // In a real app, this would come from a DB
  // Here we scan the processed directory
  const videos = await fs.readdir(PROCESSED_DIR);
  const validVideos = [];

  for (const vidId of videos) {
    if (vidId.startsWith('.')) continue; // skip hidden
    try {
      const meta = await getVideoMetadata(path.join(PROCESSED_DIR, vidId, '720p'));
      validVideos.push({
        id: vidId,
        title: `Video ${vidId}`,
        ...meta
      });
    } catch (e) {
      // ignore unprocessed
    }
  }

  return { items: validVideos };
});

// 3. Segment Endpoint
fastify.get('/video/:id/segment/:index', async (request, reply) => {
  const { id, index } = request.params;
  const { res = '720p' } = request.query;
  
  const videoDir = path.join(PROCESSED_DIR, id, res);
  let filePath;

  if (index === 'init') {
    filePath = path.join(videoDir, 'init.mp4');
  } else {
    filePath = path.join(videoDir, `segment_${index}.m4s`);
  }

  if (!await fs.pathExists(filePath)) {
    return reply.code(404).send({ error: 'Segment not found' });
  }

  const stream = fs.createReadStream(filePath);
  reply.header('Content-Type', 'video/mp4');
  reply.header('Cache-Control', 'public, max-age=31536000');
  return reply.send(stream);
});

// Helper to process from URL
fastify.post('/process-url', async (request, reply) => {
  console.log("RUNNING PROCESS URL");
  
  const { url, id } = request.body || {};
  
  if (!url || !id) {
    return reply.code(400).send({ error: 'Missing url or id' });
  }

  const inputPath = path.join(UPLOAD_DIR, `${id}.mp4`);
  const outputDir = path.join(PROCESSED_DIR, id, '720p');

  try {
    console.log(`Downloading ${url} to ${inputPath}...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.statusText}`);
    
    const buffer = await response.arrayBuffer();
    await fs.writeFile(inputPath, Buffer.from(buffer));
    console.log(`Download complete. Starting processing...`);

    // Run in background
    processVideo(inputPath, outputDir, '720p')
      .then(() => console.log(`Finished processing ${id}`))
      .catch(err => console.error(`Failed processing ${id}`, err));

    return { status: 'Download complete, processing started' };
  } catch (err) {
    console.error(err);
    return reply.code(500).send({ error: 'Failed to download video', details: err.message });
  }
});

// Upload Endpoint
fastify.post('/upload', async (request, reply) => {
  const data = await request.file();
  
  if (!data) {
    return reply.code(400).send({ error: 'No file uploaded' });
  }

  // We need a unique ID. For simplicity, use timestamp or random string if not provided in fields
  // But multipart fields are tricky to read *before* file if not careful. 
  // Let's assume the filename is the ID or generate one.
  const id = path.parse(data.filename).name.replace(/[^a-zA-Z0-9]/g, '_') + '_' + Date.now();
  const filename = `${id}.mp4`;
  const inputPath = path.join(UPLOAD_DIR, filename);
  const outputDir = path.join(PROCESSED_DIR, id, '720p');

  console.log(`Receiving upload: ${filename}`);

  await pipeline(data.file, fs.createWriteStream(inputPath));

  const stats = await fs.stat(inputPath);
  console.log(`Upload saved to ${inputPath} (${stats.size} bytes). Starting processing...`);

  // Run in background
  processVideo(inputPath, outputDir, '720p')
    .then(() => console.log(`Finished processing ${id}`))
    .catch(err => console.error(`Failed processing ${id}`, err));

  return { status: 'Upload complete, processing started', id };
});

// Start server
const start = async () => {
  try {
    await fastify.listen({ port: 3001, host: '0.0.0.0' });
    console.log('Server running at http://localhost:3001');
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
