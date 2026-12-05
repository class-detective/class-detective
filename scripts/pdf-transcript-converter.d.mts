import type { Transcript } from "./transcript-converter.mjs";

export type PdfTextItem = { str: string; x: number; y: number; width: number };

/** Minimal slice of the pdfjs-dist API the converter uses. */
export type PdfJs = {
  getDocument(source: { data: Uint8Array | ArrayBuffer; isEvalSupported?: boolean; verbosity?: number }): { promise: Promise<unknown> };
};

export function readPdfTextItems(pdfjs: PdfJs, data: Uint8Array | ArrayBuffer): Promise<PdfTextItem[][]>;
export function convertPdfTextToTranscript(pages: PdfTextItem[][]): Transcript;
export function convertPdfToTranscript(pdfjs: PdfJs, data: Uint8Array | ArrayBuffer): Promise<Transcript>;
export function fixSplitWords(text: string, splitWords?: string[][]): string;
export function findSplitWords(OPS: Record<string, number>, operatorList: { fnArray: number[]; argsArray: unknown[] }): string[][];
