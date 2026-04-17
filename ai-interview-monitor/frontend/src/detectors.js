export const setupDetectors = (onSuspiciousEvent) => {
  let inactivityTimer = null;
  let isInactive = false;
  let lastTabSwitch = 0;

  // 1. Tab Switch Detection (Debounced)
  const handleVisibility = () => {
    if (document.hidden) {
      const now = Date.now();
      if (now - lastTabSwitch > 2000) { // 2-second debounce
        lastTabSwitch = now;
        onSuspiciousEvent({ type: 'Tab Switch', penalty: 10 });
      }
    }
  };

  document.addEventListener('visibilitychange', handleVisibility);

  // 2. Inactivity Detection
  const resetInactivity = () => {
    if (isInactive) {
      isInactive = false; // User returned
    }
    
    if (inactivityTimer) clearTimeout(inactivityTimer);
    
    inactivityTimer = setTimeout(() => {
      if (!isInactive) {
        isInactive = true;
        onSuspiciousEvent({ type: 'Inactivity (15s)', penalty: 5 });
      }
    }, 15000); // 15 seconds
  };

  const activityEvents = ['mousemove', 'keydown', 'click', 'scroll'];
  activityEvents.forEach(e => window.addEventListener(e, resetInactivity, { passive: true }));
  resetInactivity(); // Initialize timer

  // Cleanup function
  return () => {
    document.removeEventListener('visibilitychange', handleVisibility);
    activityEvents.forEach(e => window.removeEventListener(e, resetInactivity));
    if (inactivityTimer) clearTimeout(inactivityTimer);
  };
};

// Basic Face Presence Proxy (Checks if video stream is active/black)
export const setupFaceDetection = (videoElement, onSuspiciousEvent) => {
  let faceCheckInterval = null;
  let missingCount = 0;

  faceCheckInterval = setInterval(() => {
    if (!videoElement || !videoElement.srcObject) return;

    // Create a temporary canvas to check video frame brightness
    const canvas = document.createElement('canvas');
    canvas.width = 64; 
    canvas.height = 64;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(videoElement, 0, 0, 64, 64);
    
    const frame = ctx.getImageData(0, 0, 64, 64);
    let totalBrightness = 0;
    
    for (let i = 0; i < frame.data.length; i += 4) {
      // R+G+B
      totalBrightness += frame.data[i] + frame.data[i+1] + frame.data[i+2];
    }
    
    const avgBrightness = totalBrightness / (64 * 64 * 3);
    
    // If average brightness is extremely low, likely webcam covered or missing
    if (avgBrightness < 10) {
      missingCount++;
      if (missingCount === 3) { // Requires 3 consecutive seconds of missing face
        onSuspiciousEvent({ type: 'Face Missing', penalty: 7 });
        missingCount = 0; // reset to avoid spam
      }
    } else {
      missingCount = 0; // Face present, reset counter
    }
  }, 1000);

  return () => {
    if (faceCheckInterval) clearInterval(faceCheckInterval);
  };
};