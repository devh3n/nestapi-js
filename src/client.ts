import {
  ApiError,
  BadRequestError,
  EmptyAnswerError,
  ForbiddenError,
  ServerError,
  ServiceNotFoundError,
  TransportError,
  UnauthorizedError,
  UpstreamUnavailableError,
  ValidationError,
} from "./errors.js";
import { ApiResponse, isPlainObject } from "./response.js";

const DEFAULT_BASE_URL = "https://api.nestapi.ir";

const DEFAULT_TIMEOUT = 30000;

const HEADERS = { Accept: "application/json" };

// A Map, so that codes like "constructor" find nothing.
const ERROR_CLASSES = new Map<string, typeof ApiError>([
  ["BAD_REQUEST", BadRequestError],
  ["NOT_FOUND", ServiceNotFoundError],
  ["PARAM_NOT_FOUND", ValidationError],
  ["INVALID_PARAM_VALUE", ValidationError],
  ["UNAUTHORIZED", UnauthorizedError],
  ["FORBIDDEN", ForbiddenError],
  ["UPSTREAM_UNAVAILABLE", UpstreamUnavailableError],
  ["EMPTY_ANSWER", EmptyAnswerError],
  ["INTERNAL_ERROR", ServerError],
]);

const PUBLIC_METHODS = ["call", "request", "version", "withVersion", "withApiKey"] as const;
const PUBLIC_METHODS_BY_LOWERCASE = new Map(
  PUBLIC_METHODS.map((name) => [name.toLowerCase(), name]),
);

// Fatal, so that invalid UTF-8 is a bad body rather than replacement characters.
const decoder = new TextDecoder("utf-8", { fatal: true });

export interface NestApiOptions {
  /** Optional bearer token. */
  apikey?: string | null;

  /** API version; used as the `/vN/` path prefix. Defaults to 1. */
  version?: number;

  /** Root of the API. */
  baseUrl?: string;

  /**
   * Milliseconds; defaults to 30000. Applies to the default fetch only: an
   * injected fetch brings its own timeout.
   */
  timeout?: number;

  /** Used instead of the global `fetch`. */
  fetch?: typeof globalThis.fetch;
}

/** A service: takes no arguments or a single plain object of parameters. */
export interface ServiceMethod {
  (): Promise<ApiResponse>;
  (params: object): Promise<ApiResponse>;
}

interface ClientState {
  readonly apikey: string;
  readonly version: number;
  readonly baseUrl: string;
  readonly timeout: number;
  readonly fetch: typeof globalThis.fetch | undefined;
}

// Kept outside the instance, as #private fields fail behind a Proxy.
const states = new WeakMap<object, ClientState>();

const routing: ProxyHandler<NestApiClient> = {
  get(target, key, receiver) {
    if (typeof key === "symbol") {
      return Reflect.get(target, key, receiver);
    }

    const publicMethod = PUBLIC_METHODS_BY_LOWERCASE.get(key.toLowerCase());
    if (publicMethod !== undefined) {
      return Reflect.get(target, publicMethod, receiver);
    }

    if (
      key in target ||
      key === "then" ||
      key === "toJSON"
    ) {
      return Reflect.get(target, key, receiver);
    }

    const route = toRoute(key);

    // Async, so that bad arguments reject instead of throwing.
    return async (...args: unknown[]): Promise<ApiResponse> => {
      if (args.length > 1 || (args.length === 1 && !isPlainObject(args[0]))) {
        throw new TypeError("Parameters must be a single plain object.");
      }

      return target.call(route, args[0] as object | undefined);
    };
  },
};

/**
 * Dynamic NestAPI client.
 *
 * Any property is a service: its name is turned into a route, so services can
 * come and go without changes here. Getting a property sends nothing; only the
 * call does.
 *
 *     await api.ipInfo({ ip: "8.8.8.8" });  // POST /v1/ip-info?ip=8.8.8.8
 *
 * The public method names (`call`, `request`, `version`, `withVersion`, and
 * `withApiKey`) are case-insensitive like PHP methods. Services named `then`,
 * `toJSON`, or after a member of `Object.prototype` such as `constructor` or
 * `toString` must be reached through {@link call}, e.g.
 * `await api.call("version")`.
 */
class NestApiClient {
  constructor(options: NestApiOptions = {}) {
    if (!isPlainObject(options)) {
      throw new TypeError("Options must be a plain object.");
    }

    const {
      apikey = null,
      version = 1,
      baseUrl = DEFAULT_BASE_URL,
      timeout = DEFAULT_TIMEOUT,
      fetch,
    } = options as NestApiOptions;

    if (apikey !== null && typeof apikey !== "string") {
      throw new TypeError("API key must be a string or null.");
    }

    return bind(this, {
      apikey: apikey ?? "",
      version: checkVersion(version),
      baseUrl: baseUrl.replace(/\/+$/, ""),
      timeout: fetch === undefined ? checkTimeout(timeout) : timeout,
      fetch: fetch ?? undefined,
    });
  }

  /** POST a service by its exact route name, without any conversion. */
  call(service: string, params?: object): Promise<ApiResponse> {
    return this.request("POST", service, params);
  }

  /** Send any HTTP method. Parameters still go in the query string. */
  async request(method: string, service: string, params?: object): Promise<ApiResponse> {
    if (typeof method !== "string" || typeof service !== "string") {
      throw new TypeError("The method and the service must be strings.");
    }

    const state = states.get(this) as ClientState;
    const url = buildUrl(state, service, params);
    const headers: Record<string, string> = { ...HEADERS };
    if (state.apikey !== "") {
      headers["Authorization"] = `Bearer ${state.apikey}`;
    }
    const init: RequestInit = { method: method.toUpperCase(), headers };

    let status: number;
    let body: ArrayBuffer;

    try {
      // Called on its own, since a browser rejects fetch as a method of another object.
      const send = state.fetch ?? globalThis.fetch;
      const response = await send(
        url,
        state.fetch ? init : { ...init, signal: AbortSignal.timeout(state.timeout) },
      );

      status = response.status;
      body = await response.arrayBuffer();
    } catch (error) {
      throw new TransportError(`Request failed: ${describe(error)}`, { cause: error });
    }

    return parse(body, status);
  }

  /** @deprecated Use withVersion() instead. */
  version(version: number): this {
    const state = states.get(this) as ClientState;
    const checked = checkVersion(version);
    const copy = Object.assign(Object.create(Object.getPrototypeOf(this)), this);

    return bind(copy, { ...state, version: checked }) as this;
  }

  /** Return a copy bound to another API version; this instance is unchanged. */
  withVersion(version: number): this {
    return this.version(version);
  }

  /** Return a copy bound to another API key; this instance is unchanged. */
  withApiKey(apikey: string): this {
    if (typeof apikey !== "string" || apikey.trim() === "") {
      throw new TypeError("API key cannot be empty.");
    }

    const state = states.get(this) as ClientState;
    const copy = Object.assign(Object.create(Object.getPrototypeOf(this)), this);

    return bind(copy, { ...state, apikey }) as this;
  }
}

Object.defineProperty(NestApiClient, "name", { value: "NestApi" });

/** Any property that is not a public method is a service, except these. */
type Services = {
  readonly then?: undefined;
  readonly toJSON?: undefined;
} & {
  [service: string]: ServiceMethod;
};

/**
 * Dynamic NestAPI client; see {@link NestApiClient}.
 *
 * Services named `call`, `request`, `version`, `withVersion`, or `withApiKey`,
 * or after a member of `Object.prototype`, must be reached through `api.call()`.
 */
export type NestApi = NestApiClient & Services;

/**
 * Dynamic NestAPI client; see {@link NestApiClient}.
 *
 * Services named `call`, `request`, `version`, `withVersion`, or `withApiKey`,
 * or after a member of `Object.prototype`, must be reached through `api.call()`.
 */
export const NestApi = NestApiClient as unknown as new (options?: NestApiOptions) => NestApi;

function bind(target: NestApiClient, state: ClientState): NestApiClient {
  const client = new Proxy(target, routing);

  states.set(client, state);

  // Bound, so that `const { call } = api` works like `const { bmi } = api`.
  for (const name of PUBLIC_METHODS) {
    const method = target[name] as (...args: never[]) => unknown;

    Object.defineProperty(target, name, {
      value: method.bind(client),
      configurable: true,
      writable: true,
    });
  }

  return client;
}

function checkVersion(version: unknown): number {
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new TypeError(`API version must be an integer, got ${String(version)}.`);
  }

  if (version < 1 || !Number.isSafeInteger(version)) {
    throw new RangeError(`API version must be a positive integer, got ${version}.`);
  }

  return version;
}

function checkTimeout(timeout: unknown): number {
  if (typeof timeout !== "number" || timeout <= 0) {
    throw new RangeError("Timeout must be greater than zero.");
  }

  return timeout;
}

function toRoute(name: string): string {
  return name.replace(/[A-Z]/g, (char, index) =>
    index ? `-${char.toLowerCase()}` : char.toLowerCase(),
  );
}

function buildUrl(state: ClientState, service: string, params: object | undefined): string {
  if (params !== undefined && !isPlainObject(params)) {
    throw new TypeError("Parameters must be a plain object.");
  }

  const path = service.split("/").map(encode).join("/");
  const url = `${state.baseUrl}/v${state.version}/${path}`;
  const query = buildQuery(params ?? {});

  return query ? `${url}?${query}` : url;
}

/**
 * Encode parameters the same way as the PHP and Python clients.
 *
 * Booleans become `true`/`false`, the only form the server accepts. Arrays
 * become repeated keys (`a=1&a=2`), nested objects become `a[b]=1`, and null and
 * undefined are left out. Spaces are sent as `%20`.
 */
function buildQuery(params: object): string {
  const pairs: string[] = [];

  for (const [name, item] of Object.entries(params)) {
    const numericName = Number(name);
    if (Number.isSafeInteger(numericName) && String(numericName) === name) {
      throw new TypeError("Parameters must be named.");
    }

    for (const [key, value] of flatten(name, item)) {
      const encodedKey = encode(key).replace(/%5B\d+%5D$/g, "");
      pairs.push(`${encodedKey}=${encode(value)}`);
    }
  }

  return pairs.join("&");
}

function* flatten(key: string, value: unknown): Generator<[string, string]> {
  if (value === null || value === undefined) {
    return;
  }

  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      yield* flatten(`${key}[${index}]`, item);
    }
  } else if (isPlainObject(value)) {
    for (const [name, item] of Object.entries(value)) {
      yield* flatten(`${key}[${name}]`, item);
    }
  } else if (["object", "function", "symbol"].includes(typeof value)) {
    throw new TypeError(`Parameter "${key}" cannot be sent in a query string.`);
  } else {
    yield [key, String(value)];
  }
}

// encodeURIComponent leaves !'()* alone, which PHP's rawurlencode does not.
function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parse(body: ArrayBuffer, status: number): ApiResponse {
  let payload: unknown;

  try {
    payload = JSON.parse(decoder.decode(body));
  } catch (error) {
    throw new TransportError(`Response is not valid JSON (HTTP ${status}).`, { cause: error });
  }

  if (!isPlainObject(payload) || typeof payload["success"] !== "boolean") {
    throw new TransportError(`Response has no "success" field (HTTP ${status}).`);
  }

  if (payload["success"]) {
    return ApiResponse.fromObject(payload);
  }

  throw toError(payload["error"], status);
}

function toError(error: unknown, status: number): ApiError {
  const fields = isPlainObject(error) ? error : {};
  const code = typeof fields["code"] === "string" ? fields["code"] : "";
  const message =
    typeof fields["message"] === "string" ? fields["message"] : `API error (HTTP ${status}).`;
  const ErrorClass = ERROR_CLASSES.get(code) ?? (status >= 500 ? ServerError : ApiError);

  return new ErrorClass(message, code, status, fields["details"] ?? null);
}
