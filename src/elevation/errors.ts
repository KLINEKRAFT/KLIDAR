export type ElevationErrorCode = 'no-tiles' | 'offline' | 'read-failed';

export class ElevationError extends Error {
  constructor(public code: ElevationErrorCode, message: string) {
    super(message);
    this.name = 'ElevationError';
  }
}
