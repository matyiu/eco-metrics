# ADR-12: Offline MMDB Geolocation for `GeoIpPort`

## Status
Accepted

## Context
`TelemetryProcessor` resolves a device's ISO 3166-1 alpha-2 `countryCode` using local OS signals (`timezone`, `locale`) and `publicIp` via `GeoIpPort` ([ADR-04](ADR-04-ports-strategy-local-vs-production.md)). Issue #4 evaluated whether real IP-to-country resolution can be done without creating paid accounts or leaking raw user/device IP addresses to third-party APIs.

There is no pure mathematical or deterministic algorithm to compute a country from an IP address alone: IP blocks are allocated dynamically by IANA and Regional Internet Registries (RIPE, ARIN, APNIC, LACNIC, AFRINIC) and announced or leased across borders via BGP. Real IP-to-country resolution always requires a compiled lookup dataset.

Under GDPR, a device's `publicIp` is personal data. Sending it to an external HTTP GeoIP API introduces a third-party data processor, network latency, rate limits, and potential cross-border transfer compliance obligations.

## Decision
Implement an **offline MMDB adapter** (`MaxMindGeoIpProvider` using `mmdb-lib`, MIT license) behind `GeoIpPort` when `GEOIP_PROVIDER=maxmind` and `GEOIP_DB_PATH` is set:

- **Default local dev/tests:** Keep `GEOIP_PROVIDER=mock` so the repository runs with zero external files.
- **Recommended free database:** **DB-IP Country Lite (`.mmdb`)** — free, monthly updates, CC BY 4.0 (attribution required), no account or license key required.
- **Drop-in production option:** **MaxMind GeoLite2 Country / GeoIP2 Country (`.mmdb`)** — identical MMDB schema (`country.iso_code`), no code changes needed.
- **Binary files excluded from Git:** `*.mmdb` is gitignored; operators mount or download the database at runtime and configure `GEOIP_DB_PATH`.
- **Resilient fallback:** Private, loopback, link-local, malformed, or missing-DB lookups return `null` (with a single warning on load failure), letting `resolveCountryFromSignals` fall back to `timezone` → `locale` → `DEFAULT_TENANT_COUNTRY_CODE`.

## Alternatives Considered
- **`country.is` (HTTP API):** Free, no key, ~10 req/s, commercial-friendly, but transmits raw `publicIp` to a third party.
- **`ipwho.is` (HTTP API):** Free tier (1,000 req/day), provides richer VPN/ASN/security metadata, but transmits raw `publicIp` to a third party and requires GDPR/DPA review before production use.
- **`ip-api.com` (HTTP API):** Free tier is HTTP-only and strictly prohibits commercial use.

## Consequences
- **Positive:** Raw `publicIp` never leaves the backend host (strongest GDPR data-minimization posture); zero external latency, outages, or rate limits; works offline; no account required for DB-IP Lite.
- **Trade-off:** Requires periodic monthly `.mmdb` refresh and does not expose ASN/VPN-exit flags; if richer VPN detection is needed later, a dedicated HTTP adapter (e.g., `ipwho.is`) or commercial MMDB database can be plugged in behind `GeoIpPort` without touching domain logic.
