const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs-extra');

const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
ffmpeg.setFfmpegPath(ffmpegPath);

const SEGMENT_DURATION = 4; // seconds

/**
 * Process a video file: transcode and segment it.
 * @param {string} inputPath - Path to source video.
 * @param {string} outputDir - Directory to save segments.
 * @param {string} resolution - '1080p', '720p', '480p'.
 */
async function processVideo(inputPath, outputDir, resolution = '720p') {
  await fs.ensureDir(outputDir);

  const resolutionMap = {
    '1080p': '1920x1080',
    '720p': '1280x720',
    '480p': '854x480'
  };

  const size = resolutionMap[resolution] || '1280x720';
  
  return new Promise((resolve, reject) => {
    console.log(`Starting processing for ${inputPath} at ${resolution}...`);
    
    ffmpeg(inputPath)
      .outputOptions([
        '-c:v libx264',
        '-crf 23',
        '-preset veryfast',
        '-r 30', // Force 30fps so -g 48 is consistently ~1.6s
        '-c:a aac',
        '-b:a 128k',
        '-vf scale=' + size,
        '-g 48', // Keyframe interval (GOP)
        '-keyint_min 48',
        '-sc_threshold 0', // Disable scene cut detection for consistent segments
        '-f hls',
        `-hls_time ${SEGMENT_DURATION}`,
        '-hls_list_size 0', // Include all segments in playlist
        '-hls_playlist_type vod',
        '-hls_segment_type fmp4',
        `-hls_segment_filename ${path.join(outputDir, 'segment_%d.m4s')}`,
        '-hls_fmp4_init_filename init.mp4' // Explicitly name the init segment
      ])
      .output(path.join(outputDir, 'playlist.m3u8'))
      .on('end', () => {
        console.log(`Processing finished for ${resolution}.`);
        resolve();
      })
      .on('error', (err) => {
        console.error('Error processing video:', err);
        reject(err);
      })
      .run();
  });
}

/**
 * Get metadata for a processed video.
 */
async function getVideoMetadata(videoDir) {
  const playlistPath = path.join(videoDir, 'playlist.m3u8');
  if (!await fs.pathExists(playlistPath)) {
    throw new Error('Video not processed');
  }

  // Parse m3u8 simply to get segment count
  const content = await fs.readFile(playlistPath, 'utf8');
  const segments = content.match(/#EXTINF:([\d\.]+),/g);
  const totalSegments = segments ? segments.length : 0;
  
  // Calculate duration
  let duration = 0;
  if (segments) {
    duration = segments.reduce((acc, curr) => {
      const dur = parseFloat(curr.match(/[\d\.]+/)[0]);
      return acc + dur;
    }, 0);
  }

  return {
    totalSegments,
    duration,
    segmentDuration: SEGMENT_DURATION
  };
}

module.exports = {
  processVideo,
  getVideoMetadata
};
