export class GatewayError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode = 500,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'GatewayError';
  }
}

export class ValidationError extends GatewayError {
  constructor(message: string, public details?: unknown) {
    super('VALIDATION_ERROR', message, 400);
    this.name = 'ValidationError';
  }
}
