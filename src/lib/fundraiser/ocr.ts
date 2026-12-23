"use client";

/** Client-side OCR for scanned statement photos (tesseract.js, free, runs in the browser). */
export async function ocrImageToText(file: File) {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(file);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
