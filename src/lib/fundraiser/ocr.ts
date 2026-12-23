"use client";
import { parseLooseText } from "./parse";

/** Client-side OCR for scanned statement photos (tesseract.js, free, runs in the browser). */
export async function ocrImageToTransactions(file: File) {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(file);
    return parseLooseText(data.text);
  } finally {
    await worker.terminate();
  }
}
