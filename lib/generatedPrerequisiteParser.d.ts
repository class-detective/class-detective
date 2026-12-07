
import type { Prerequisite } from "./prerequisiteParser";

export function parse(
  input: string,
  options?: {
    grammarSource?: string;
    [key: string]: unknown;
  }
): Prerequisite;
