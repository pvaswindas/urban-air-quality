/** Health check payload returned by GET /api/v1/health. */
export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
}

/** Standard error envelope returned by the backend API. */
export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}
