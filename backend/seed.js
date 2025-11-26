// Native fetch is available in Node.js 18+

const API_URL = 'http://localhost:3001/process-url';

const VIDEOS = [
  {
    id: 'big_buck_bunny',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
  },
  {
    id: 'elephants_dream',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4'
  },
  {
    id: 'for_bigger_blazes',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4'
  },
  {
    id: 'for_bigger_escapes',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4'
  }
];

async function seed() {
  console.log('Starting seed process...');

  for (const video of VIDEOS) {
    console.log(`Processing ${video.id}...`);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(video)
      });
      
      const data = await res.json();
      if (res.ok) {
        console.log(`[SUCCESS] ${video.id}:`, data);
      } else {
        console.error(`[ERROR] ${video.id}:`, data);
      }
    } catch (err) {
      console.error(`[FAILED] ${video.id}:`, err.message);
    }
  }

  console.log('Seed requests sent. Videos are processing in the background.');
}

seed();
