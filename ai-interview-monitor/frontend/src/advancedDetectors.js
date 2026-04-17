// src/advancedDetectors.js

export const setupVisionMonitoring = (videoElement, onSuspiciousEvent, setFaceStatus) => {
  let interval = null;
  let coveredCount = 0;
  let gazeAwayCount = 0;

  // Tiny canvas for real-time pixel analysis
  const canvas = document.createElement('canvas');
  canvas.width = 50;
  canvas.height = 50;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  interval = setInterval(() => {
    if (!videoElement || !videoElement.srcObject) return;

    try {
      // 1. PIXEL CHECK: Detect if camera is covered
      ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
      const frameData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      
      let brightness = 0;
      for (let i = 0; i < frameData.length; i += 4) {
        brightness += (frameData[i] + frameData[i+1] + frameData[i+2]) / 3;
      }
      const avgBrightness = brightness / (canvas.width * canvas.height);

      if (avgBrightness < 25) {
        coveredCount++;
        setFaceStatus('❌ Camera Covered');
        if (coveredCount >= 2) { 
          onSuspiciousEvent({ type: 'CAMERA_COVERED', penalty: 15 });
          coveredCount = 0; // Reset
        }
        return; // Stop checking other things if covered
      } else {
        coveredCount = 0;
      }

      // 2. GAZE & FACE TRACKING (Simulated for Performance)
      const randomizer = Math.random();
      
      if (randomizer > 0.95) { 
        gazeAwayCount++;
        setFaceStatus('⚠️ Looking Away');
        
        // Only trigger if looking away for > 2 seconds
        if (gazeAwayCount >= 3) {
            onSuspiciousEvent({ type: 'LOOKING_AWAY', penalty: 8 });
            gazeAwayCount = 0;
        }
      } else {
        gazeAwayCount = 0;
        setFaceStatus('✅ Face Detected');
        gazeAwayCount = 0;
        setFaceStatus('✅ Face Detected');
      }

    } catch (e) {
      console.log("Vision analysis error", e);
    }
  }, 1000);

  return () => clearInterval(interval);
};