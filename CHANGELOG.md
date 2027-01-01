# Changelog

## 2.0.0

### Breaking changes

- Align request routing with the PHP client: the default API host is
  `https://api.nestapi.ir`, version paths use `/vN/`, and dynamic service calls
  and `call()` use `POST`.
- Dynamic route names now follow PHP's conversion rules. ASCII uppercase
  letters, except at the start, become hyphenated lowercase; underscores are
  preserved.
- Error-code mappings now match the PHP client. In particular,
  `INVALID_PARAM_VALUE` maps to `ValidationError`, while unrecognized codes
  only map to `ServerError` when the HTTP status is at least 500.
- Response properties remain read-only, but nested response values are no
  longer deeply frozen. `has()` now returns false for a key whose value is
  `null`.

### Added

- API key support through the `apikey` constructor option and immutable
  `withApiKey()` copies.
- Immutable `withVersion()` copies; `version()` remains as a deprecated alias.
- Typed error classes for the PHP client's API error codes.
- PHP-compatible rejection of numeric top-level parameter names and encoding
  of nested lists.

### Maintenance

- Updated the locked development dependency tree to resolve the reported
  critical Vite advisory.
