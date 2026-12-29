# ADR-13: Carbon Emission Factor Source (OWID/Ember CSV)

## Status
Accepted

## Context
Eco-Metrics needs real country-level electricity carbon intensity (`gCO₂e/kWh`) and nuclear waste factors (`mgRadioactive/kWh`) to populate `eco_emission_factors` in MongoDB (`PrimaryDB`) per [ADR-03](ADR-03-on-read-emissions-calculation.md). Previously, only a 15-country static seed (`CARBON_PROVIDER=static`) and an optional Electricity Maps API adapter (`CARBON_PROVIDER=electricity-maps`) existed.

Public energy datasets (Ember / Our World in Data) identify countries with 3-letter ISO-3166 codes (`ESP`, `FRA`, `USA`, and `OWID_WRL` for the world average), whereas Eco-Metrics uses 2-letter ISO-3166 codes (`ES`, `FR`, `US`) everywhere. Because neither Node.js `Intl` nor `countries-and-timezones` (used for GeoIP timezone resolution) includes alpha-3 → alpha-2 mapping, translating those codes requires `i18n-iso-countries` in `apps/eco-jobs`.

## Options Considered

| Option | Cost / Auth | Coverage & Freshness | Nuclear Share Included? | Trade-offs |
| :--- | :--- | :--- | :--- | :--- |
| **A. OWID / Ember CSV** (`owid-csv`) | Free, keyless, CC-BY | ~200+ countries, annual (or monthly grapher CSV) | Yes (`owid-energy-data.csv` has `nuclear_share_elec`) | Zero signup, commercial-friendly, reproducible offline backup; not real-time hourly data |
| **B. Ember REST API** | Free, requires API key | ~200+ countries, yearly & monthly | Yes (separate generation endpoint) | Official live API without storing CSVs; adds key management and external runtime dependency |
| **C. Electricity Maps API** *(existing)* | Free tier non-commercial & zone-limited; paid for commercial | Live/latest spot reading | Separate endpoint | Real-time grid intensity; free tier cannot be used commercially or globally |
| **D. Commercial aggregators** (e.g., Climatiq, emissions.dev) | Paid / limited free quota | Global, curated multi-source | Varies | Highest accuracy & SLA for paid production fleets; ongoing cost and vendor lock-in |

## Decision
- Add **`OwidCsvCarbonIntensityProvider`** (`CARBON_PROVIDER=owid-csv`) behind `CarbonIntensityPort` ([ADR-04](ADR-04-ports-strategy-local-vs-production.md)), supporting both:
  - **Offline manual backup/seed** via `CARBON_CSV_PATH` (gitignored under `apps/eco-jobs/data/*.csv`, mirroring [ADR-12](ADR-12-offline-geoip-mmdb.md)).
  - **Direct HTTPS fetch** via `CARBON_CSV_URL` (defaulting to OWID's `owid-energy-data.csv`).
- Keep `CARBON_PROVIDER=static` as the zero-setup default and retain `electricity-maps` as an optional adapter.
- Keep persistence **MongoDB-only** per [ADR-03](ADR-03-on-read-emissions-calculation.md); Redis caching remains deferred until high-scale deployments (or when metering paid commercial API calls).
- Derive `mgRadioactivePerKwh` from `nuclear_share_elec` using the literature mid-point of **3.0 mg/kWh** of nuclear electricity (2.8–3.4 mg/kWh range):
  `mgRadioactivePerKwh = round4((nuclear_share_elec / 100) * 3.0)`
  When a country has no nuclear generation share data (or `0%`), record **`0`** rather than inventing a fallback value.
- Use `i18n-iso-countries` in `apps/eco-jobs` to map ISO-3166 alpha-3 codes to alpha-2 (`OWID_WRL` → `DEFAULT`).

## Consequences
- **Positive:** Free, keyless, reproducible global coverage (~200+ countries) with zero invented radioactive waste factors; works offline; clean fallback to the static seed on missing file or HTTP failure.
- **Trade-off:** Annual CSV data lags real-time grid conditions and requires periodic refresh when used offline.
- **Future path:** If monthly automated updates become valuable, add an **Ember REST API** adapter (Option B) behind `CarbonIntensityPort`. At paid production scale with SLA/audit requirements, adopt a **commercial aggregator** (Option D) paired with monthly Redis caching to stay within API quotas.
