# Product Definition

Eco-Metrics is a B2B environmental monitoring module for corporate IT fleets (workstations, monitors, and printers). It turns hardware activity, power draw, and print volume into **carbon footprint ($\text{kgCO}_2\text{e}$)** and **radioactive waste** metrics tied to each device's local electricity mix.

## Design Principles

- **Non-punitive awareness:** Present metrics with positive reinforcement and actionable tips so teams want to reduce waste, rather than naming or penalizing individual employees.
- **Trends over decimal precision:** The business value lies in orders of magnitude and directional progress over time, not lab-grade accounting.
- **Raw activity separate from impact factors:** Record underlying quantities first (energy, active/idle hours, printed pages, resolved country) and compute environmental impact using configurable factors on read. Updating factor sources or closing a month never requires reprocessing historical telemetry.

## Business Rules

### Normalized Monthly Trends
Primary KPI cards compare the current month against the previous month using a **normalized daily rate** (`currentDailyRate` vs. `previousDailyRate` in `eco-api`) rather than raw totals. That avoids misleading drops when comparing a partial month in progress against a closed month.

### Location Resolution & Privacy (Anti-VPN)
Electricity carbon intensity depends on the country where a device physically operates. When a VPN or proxy causes the public IP country to disagree with local device signals, Eco-Metrics resolves the country in strict priority order:

1. `timezone` (IANA zone)
2. `locale` (BCP-47 tag)
3. `publicIp` (GeoIP lookup)

`publicIp`, `timezone`, and `locale` are used **only in-flight** during ingestion to derive the two-letter ISO `countryCode` needed for emission-factor lookup. Neither the hot store (`Redis`), primary database (`MongoDB`), nor API persists those raw signals (and VPN mismatch tracking is only an in-batch counter). Raw payloads exist briefly inside the event stream and local `bbolt` outbox while waiting to be processed or acknowledged.

By default, Eco-Metrics runs on a bundled static emission-factor seed (`CARBON_PROVIDER=static`, `static-seed-ember-owid`). Behind `CarbonIntensityPort` (see [ADR-13](adr/ADR-13-carbon-emission-factor-source.md)), two additional adapters are available: `OwidCsvCarbonIntensityProvider` (`CARBON_PROVIDER=owid-csv`, free keyless OWID/Ember CSV via local `CARBON_CSV_PATH` or `CARBON_CSV_URL`, deriving `mgRadioactivePerKwh` from `nuclear_share_elec` at `3.0 mg/kWh` and `0` when unavailable) and `ElectricityMapsCarbonIntensityProvider` (`CARBON_PROVIDER=electricity-maps` with `ELECTRICITY_MAPS_API_KEY`). Both fall back to the static seed on failure. Monthly factors carry a `provisional` status while a month is open and transition to `final` at month close.

### Conversion Baselines & Fallbacks

- **Electricity:** `gCO₂e/kWh` and `mg` radioactive waste per `kWh`, weighted by the nuclear share of the device's country grid mix.
- **Printing (A4 80 g/m²):** `4.5 gCO₂e` per B&W page and `7.0 gCO₂e` per color page. This is an initial static baseline chosen to start tracking print trends; time constraints prevented building a richer paper-LCA model.
- **Missing CPU wattage (`DEFAULT_CPU_AVG_WATTS`):** `20 W` when a device does not report measured CPU power (e.g., unprivileged agent fallback or missing hardware sensor).
- **Missing display wattage (`DISPLAY_WATTS_BY_INCHES`):** Estimated from the closest known diagonal size in inches to avoid false `0 gCO₂e` readings. These numbers come from a rough average/median of common monitor sizes and resolutions carried over as a pragmatic starting point—good enough for trends, though worth calibrating and keeping updated over time:

| Diagonal (in) | Estimated Power (W) |
| ---: | ---: |
| 15.0 | 20 |
| 20.0 | 22 |
| 21.5 | 16 |
| 22.0 | 18 |
| 23.0 | 19 |
| 23.8 | 15 |
| 24.0 | 15 |
| 24.1 | 13 |
| 27.0 | 24 |
| 42.5 | 75 |

When a Linux display is powered down via DPMS for more than 50% of a 5-minute window, the agent reports `powerWatts: 0` (majority-state rule in `sampling_window.go`), and the backend uses nullish coalescing (`??`) so `0 W` is preserved instead of applying the table above.

### Everyday Equivalencies & Tips
- Headline KPI cards pair raw emissions with relatable comparisons (e.g., short-haul flights, kilometers driven, trees needed) so orders of magnitude are immediately clear.
- When a trend **improves** (down), the banner celebrates the savings with its equivalency.
- When a trend **worsens** (up), the banner surfaces constructive, actionable tips rather than blame.

### Presentation Conventions
- Accumulated durations are displayed in hours (never converted to days).
- Number formatting respects the viewer's locale.
- The Energy view's metric toggle (`CO₂` vs. `Radioactive waste`) persists across browser sessions.

### Privacy by Design (Local Agent)
The Linux device agent is strictly non-invasive. It never captures or transmits window titles, running application lists, keystrokes, screenshots, or print document names (`job-name`). Hardware identifiers (SMBIOS UUID / `/etc/machine-id`) are hashed locally with SHA-256 before leaving the host.

> **TODO / Production note — virtual printers:** In the current local demo setup, virtual printers such as *Print to PDF* are intentionally not filtered so the full printing pipeline can be verified without physical hardware. Before any real production deployment, filter virtual/PDF queues so non-physical pages are excluded from footprint metrics.

## Scope & Explicit Non-Goals

Eco-Metrics tracks workstations (simulated fleets and a real Linux desktop agent), connected monitors, and printing activity across three core dashboard views: **Overview**, **Printing**, and **Energy** (plus per-device inspection).

The following items are **out of scope**:

- **Authentication & multi-org switcher:** Single demo tenant (`demo-tenant-01`) with no login in the current build; entities and keys are partitioned by `clientId` from day one for future multi-tenancy.
- **Multi-OS desktop agents & MDM packaging:** Windows/macOS agents, enterprise MDM distribution, and multi-tenant pairing flows.
- **Additional hardware sensors:** GPU, battery charging losses, and external peripherals.
- **Cloud VMs, VDI & multi-user headless servers:** Missing host power sensors, inverted IP-location heuristics, and concurrent remote sessions.
- **Sleep / standby wattage accounting:** Suspend intervals are excluded from active and idle totals rather than estimating standby power.
- **Wall-charge battery accounting:** Laptop energy is attributed at discharge/consumption time rather than tracking AC vs. battery charging inefficiency.
- **Mixed-window display power ratios:** Displays use majority-state DPMS per 5-minute window rather than `{ min, avg, max }` watt aggregates.
- **Mobile device telemetry agent (rejected):** Live smartphone energy tracking was evaluated and rejected on materiality, OS, and privacy grounds—see [ADR-11](adr/ADR-11-android-mobile-agent-rejected.md).

*For system design and component boundaries, see [architecture.md](architecture.md). For payload schemas, endpoints, and storage layouts, see [contracts.md](contracts.md).*
