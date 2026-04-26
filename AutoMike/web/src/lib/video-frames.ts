/** Browser-only: sample JPEG frames from a video file for vision analysis. */
export async function sampleVideoFrames(
  file: File,
  count = 3
): Promise<{ base64: string; mediaType: string }[]> {
  if (typeof document === "undefined") {
    throw new Error("sampleVideoFrames requires a browser environment");
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;

  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("Could not load video"));
  });

  const duration = Math.max(video.duration || 1, 0.1);
  const times = Array.from(
    { length: count },
    (_, i) => (duration * (i + 1)) / (count + 1)
  );

  const canvas = document.createElement("canvas");
  const out: { base64: string; mediaType: string }[] = [];

  try {
    for (const t of times) {
      video.currentTime = t;
      await new Promise<void>((resolve) => {
        const done = () => {
          video.removeEventListener("seeked", done);
          resolve();
        };
        video.addEventListener("seeked", done);
      });

      const w = video.videoWidth;
      const h = video.videoHeight;
      const maxW = 1280;
      const scale = w > maxW ? maxW / w : 1;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      const comma = dataUrl.indexOf(",");
      out.push({
        base64: dataUrl.slice(comma + 1),
        mediaType: "image/jpeg",
      });
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  return out;
}
