export const MAX_STUDY_BYTES = 5_000_000;

export class StudySizeError extends Error {
  constructor() {
    super("This study exceeds the 5 MB safety limit.");
    this.name = "StudySizeError";
  }
}
