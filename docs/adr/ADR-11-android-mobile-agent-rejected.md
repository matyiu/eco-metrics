# ADR-11: Android Mobile Telemetry Agent

## Status
Rejected (No-Go)

## Context
After completing the Linux workstation agent, we evaluated building a native Android telemetry agent (extending the platform to corporate smartphones) using the same on-device daemon approach: power sampling, active/AFK tracking, location signals, and offline FIFO upload.

Before writing specifications or code, we challenged the core assumption: *do organizations actually benefit from live energy telemetry agents on employee phones?*

## Evaluation Findings

### 1. Negligible Use-Phase Materiality
| Device Category | Annual Use-Phase Energy | Est. Annual Use-Phase CO₂e | Embodied Share (Manufacturing) |
| :--- | :---: | :---: | :---: |
| **Smartphone** | ~2–5 kWh/yr | ~0.7–2.3 kg/yr | **80–88%** |
| **Laptop** | ~19–75 kWh/yr | ~6.7–33.8 kg/yr | ~65–85% |
| **Desktop PC** | ~69–200+ kWh/yr | ~24.3–90+ kg/yr | Majority |
| **24" Monitor** | ~20–50 kWh/yr | ~7.0–22.5 kg/yr | ~68–71% |

A smartphone uses **15–40× less electricity per year** than a desktop PC. Even at extreme logistics scale (assuming 100% phone ownership across ~600,000 employees, benchmarked against DHL Group's sustainability report), phone charging accounts for **~0.003%** of gross emissions (~1,200 t vs. ~40.4 Mt CO₂e), and embodied manufacturing over a 3-year refresh cycle accounts for ~0.03%.

### 2. No Market Precedent for On-Device Employee Mobile Agents
Commercial Green IT and DEX platforms do not deploy continuous energy-telemetry agents on employee smartphones:
- **Resilio / Boavizta / Microsoft Sustainability Manager / Watershed / Greenly** model mobile fleets via **MDM/ITAM inventory APIs or CSV imports** combined with parametric embodied-carbon LCA factors (Scope 3 Cat. 1 / Cat. 2).
- **Nexthink** targets Windows, VDI, and monitors for sustainability metrics; its mobile product tracks DEX/compliance/battery health, not live `kWh`/CO₂e.
- **Greenspector** measures mobile app energy only inside CI/CD test labs, not employee fleets.

### 3. Severe OS & Legal Barriers
- **iOS:** No public watts/amps/voltage API (`IOKit` is private and causes App Store rejection); background execution is strictly suspended.
- **Android:** `BatteryManager` (`CURRENT_NOW` / `ENERGY_COUNTER`) has inconsistent OEM/HAL support, cannot separate SoC/screen/radio draw, and gets throttled by Doze Mode and App Standby. Print job interception is blocked by the sandbox.
- **EU Privacy / Labor Law:** Continuous telemetry tied to employee identity or location on COPE/BYOD phones triggers GDPR DPIA requirements and Works Council co-determination (e.g., German *BetrVG* § 87(1)(6)).

## Decision
**Do not build a live mobile device energy telemetry agent.**

## Consequences
- **Positive:** Avoids weeks of engineering on a feature that measures a tiny fraction of IT emissions and faces hard OS/legal blockers. Keeps focus on higher-impact workstation metrics and future Phase 3 features.
- **Alternative if mobile hardware is ever included:** Add a lightweight **MDM/ITAM inventory connector (Intune, Jamf, SOTI, CSV) + embodied-LCA lookup** to model procurement and refresh cycles (capturing 80–88% of a phone's lifetime footprint with zero app installed on any device).
