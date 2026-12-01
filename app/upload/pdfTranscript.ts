import { convertPdfToTranscript } from "../../scripts/pdf-transcript-converter.mjs";
import type { Transcript } from "../../scripts/transcript-converter.mjs";

/**
 * Converts a PDF transcript in the browser. pdf.js is loaded only when a PDF
 * is uploaded, so CSV users never download it. The file never leaves the device.
 */
export async function convertPdfFile(file: File): Promise<Transcript> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  try {
    return await convertPdfToTranscript(pdfjs, new Uint8Array(await file.arrayBuffer()));
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") {
      throw new Error("This PDF is password protected. Please remove the password and try again.");
    }
    if (cause instanceof Error && cause.name === "InvalidPDFException") {
      throw new Error("This PDF could not be read. It may be damaged; please try downloading it again.");
    }
    throw cause;
  }
}
