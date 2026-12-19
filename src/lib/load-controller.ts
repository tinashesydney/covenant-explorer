export interface LoadOperation {
  id: number;
  signal: AbortSignal;
}

export interface StudyLoadController {
  /** Abort any in-flight load and return the token for the newest one. */
  start(): LoadOperation;
  isCurrent(id: number): boolean;
  abort(): void;
}

/**
 * Monotonic study-load gate. Only the latest start() may commit state,
 * notices, validation issues, or the URL. Earlier signals are aborted.
 */
export function createStudyLoadController(): StudyLoadController {
  let current = 0;
  let controller: AbortController | null = null;

  return {
    start() {
      current += 1;
      controller?.abort();
      controller = new AbortController();
      return { id: current, signal: controller.signal };
    },
    isCurrent(id: number) {
      return id === current;
    },
    abort() {
      current += 1;
      controller?.abort();
      controller = null;
    },
  };
}
