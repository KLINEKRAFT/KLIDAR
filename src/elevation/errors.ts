/** offline: the request never got through. unavailable: the service answered with an error, or too slowly. */
export type ElevationErrorCode = 'no-tiles' | 'offline' | 'unavailable' | 'read-failed';

export class ElevationError extends Error {
  constructor(public code: ElevationErrorCode, message: string) {
    super(message);
    this.name = 'ElevationError';
  }
}
