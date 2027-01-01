/**
 * The server answered with `success: false`.
 *
 * Branch on `errorCode`, not on the message, which may change. Unrecognized
 * codes land here directly.
 */
export class ApiError extends Error {
  override name = "ApiError";

  /** Value of `error.code`; empty if the server sent none. */
  readonly errorCode: string;

  /** HTTP status code. */
  readonly status: number;

  /**
   * Value of `error.details`: an array for `PARAM_NOT_FOUND`, an object with
   * keys like `query.age` for `INVALID_PARAM_VALUE`.
   */
  readonly details: unknown;

  constructor(message = "", errorCode = "", status = 0, details: unknown = null) {
    super(message);
    this.errorCode = errorCode;
    this.status = status;
    this.details = details;
  }
}

/** NOT_FOUND: the service or the API version does not exist. */
export class ServiceNotFoundError extends ApiError {
  override name = "ServiceNotFoundError";
}

/** BAD_REQUEST: the request is malformed or invalid. */
export class BadRequestError extends ApiError {
  override name = "BadRequestError";
}

/** UNAUTHORIZED: the API key is invalid or missing. */
export class UnauthorizedError extends ApiError {
  override name = "UnauthorizedError";
}

/** FORBIDDEN: the request is not allowed. */
export class ForbiddenError extends ApiError {
  override name = "ForbiddenError";
}

/** PARAM_NOT_FOUND or INVALID_PARAM_VALUE: the server rejected the parameters. */
export class ValidationError extends ApiError {
  override name = "ValidationError";
}

/** UPSTREAM_UNAVAILABLE: the upstream service is unavailable. */
export class UpstreamUnavailableError extends ApiError {
  override name = "UpstreamUnavailableError";
}

/** EMPTY_ANSWER: the request succeeded but returned no data. */
export class EmptyAnswerError extends ApiError {
  override name = "EmptyAnswerError";
}

/** Optional specialization for applications that want to represent rate limits. */
export class RateLimitError extends ApiError {
  override name = "RateLimitError";
}

/** Any other error code with an HTTP status of 500 or above. */
export class ServerError extends ApiError {
  override name = "ServerError";
}

/**
 * No usable API answer arrived.
 *
 * Raised for a network failure, a timeout, an unreadable or non-JSON body, or a
 * body that does not follow the API format. Deliberately not an {@link ApiError}.
 * The original error, if any, is in `cause`.
 */
export class TransportError extends Error {
  override name = "TransportError";

  constructor(message = "", options?: ErrorOptions) {
    super(message, options);
  }
}
