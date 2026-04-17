export const startMultipleFaceDetection = async (videoElement, onEvent) => {
  // Dynamically load MediaPipe if not present
  if (!window.FaceDetection) {
    try {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js';
        script.onload = () => {
          const script2 = document.createElement('script');
          script2.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/control_utils/control_utils.js';
          script2.onload = () => {
            const script3 = document.createElement('script');
            script3.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/face_detection.js';
            script3.onload = resolve;
            script3.onerror = reject;
            document.head.appendChild(script3);
          };
          document.head.appendChild(script2);
        };
        script.onerror = reject;
        document.head.appendChild(script);
      });
    } catch (err) {
      console.warn('MediaPipe load failed, using fallback detection');
    }
  }

  if (!window.FaceDetection || !window.Camera) {
    // Fallback: brightness-based multi-face proxy (detects multiple light sources)
    let frameCheckInterval = null;
    let multiPersonCount = 0;
    
    frameCheckInterval = setInterval(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoElement, 0, 0, 128, 128);
      
      const imageData = ctx.getImageData(0, 0, 128, 128);
      const regions = [];
      
      // Divide frame into 4 regions
      for (let region = 0; region < 4; region++) {
        let brightness = 0;
        const start = region * 4096; // 64x64 pixels per region
        for (let i = start; i < start + 4096 * 4; i += 4) {
          brightness += imageData.data[i] + imageData.data[i+1] + imageData.data[i+2];
        }
        regions.push(brightness / (4096 * 3));
      }
      
      // If multiple distinct bright regions (likely multiple faces)
      const brightRegions = regions.filter(b => b > 40).length;
      if (brightRegions >= 2) {
        multiPersonCount++;
        if (multiPersonCount >= 5) { // 5s debounce
          onEvent({ type: 'MULTIPLE_PEOPLE', penalty: 15, count: brightRegions });
          multiPersonCount = 0;
        }
      } else {
        multiPersonCount = 0;
      }
    }, 1000);
    
    return () => clearInterval(frameCheckInterval);
  }

  let lastSpamTime = 0;

  const faceDetection = new window.FaceDetection({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection@0.4/${file}`
  });

  faceDetection.setOptions({ 
    model: 'short',
    minDetectionConfidence: 0.5 
  });

  faceDetection.onResults((results) => {
    if (results.detections && results.detections.length > 1) {
      const now = Date.now();
      if (now - lastSpamTime > 5000) {
        lastSpamTime = now;
        onEvent({ 
          type: 'MULTIPLE_PEOPLE', 
          penalty: 15,
          count: results.detections.length 
        });
      }
    }
  });

  const camera = new window.Camera(videoElement, {
    onFrame: async () => {
      if (videoElement.readyState === videoElement.HAVE_ENOUGH_DATA) {
        await faceDetection.send({ image: videoElement });
      }
    },
    width: 640, 
    height: 480
  });
  
  camera.start();

  return () => {
    camera.stop();
    faceDetection.close();
  };
};
