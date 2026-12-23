export type CountryCode = 'ES' | 'FR' | 'DE' | 'PL';

export interface CountryProfile {
  readonly code: CountryCode;
  readonly cityCodes: readonly string[];
  readonly timezone: string;
  readonly locale: string;
  readonly ipPrefixes: readonly string[];
  readonly printers: readonly string[];
}

export interface CpuProfile {
  readonly model: string;
  readonly minWatts: number;
  readonly avgMinWatts: number;
  readonly avgMaxWatts: number;
  readonly maxWatts: number;
}

export interface DisplayProfile {
  readonly model: string;
  readonly inches: number;
  readonly powerWatts: number | null;
}

export interface SimulatedDevice {
  readonly id: string;
  readonly name: string;
  readonly user: string;
  readonly country: CountryProfile;
  readonly cpu: CpuProfile;
  readonly displays: readonly DisplayProfile[];
}

export const COUNTRY_PROFILES: readonly CountryProfile[] = [
  {
    code: 'ES',
    cityCodes: ['MAD', 'BCN'],
    timezone: 'Europe/Madrid',
    locale: 'es-ES',
    ipPrefixes: ['185.22.14', '83.45.102'],
    printers: ['HP LaserJet Pro M404dn - Planta 2', 'Canon iR-ADV C3530i - Recepcion'],
  },
  {
    code: 'FR',
    cityCodes: ['PAR', 'LYS'],
    timezone: 'Europe/Paris',
    locale: 'fr-FR',
    ipPrefixes: ['90.84.12', '176.158.44'],
    printers: ['Ricoh IM C3000 - Etage 3', 'HP Color LaserJet M554 - Open Space'],
  },
  {
    code: 'DE',
    cityCodes: ['BER', 'MUC'],
    timezone: 'Europe/Berlin',
    locale: 'de-DE',
    ipPrefixes: ['91.64.20', '217.245.18'],
    printers: ['Kyocera ECOSYS M5526cdw - Etage 1', 'Brother HL-L8360CDW - Flur Ost'],
  },
  {
    code: 'PL',
    cityCodes: ['WAW', 'KRK'],
    timezone: 'Europe/Warsaw',
    locale: 'pl-PL',
    ipPrefixes: ['83.24.71', '178.42.90'],
    printers: ['Lexmark CX431adw - Pietro 4', 'HP LaserJet Enterprise M507 - Biuro B'],
  },
];

export const CPU_PROFILES: readonly CpuProfile[] = [
  {
    model: 'Intel Core i7-12700H',
    minWatts: 10,
    avgMinWatts: 22,
    avgMaxWatts: 38,
    maxWatts: 58,
  },
  {
    model: 'Intel Core i5-1345U',
    minWatts: 6,
    avgMinWatts: 14,
    avgMaxWatts: 25,
    maxWatts: 40,
  },
  {
    model: 'AMD Ryzen 7 PRO 7840U',
    minWatts: 7,
    avgMinWatts: 15,
    avgMaxWatts: 28,
    maxWatts: 42,
  },
  {
    model: 'Apple M3 Pro',
    minWatts: 4,
    avgMinWatts: 10,
    avgMaxWatts: 20,
    maxWatts: 32,
  },
];

export const DISPLAY_PROFILES: readonly DisplayProfile[] = [
  { model: 'Dell P2422H', inches: 23.8, powerWatts: 15 },
  { model: 'Dell U2723QE', inches: 27, powerWatts: 24 },
  { model: 'LG UltraFine 24', inches: 24, powerWatts: 17 },
  { model: 'HP E27 G5', inches: 27, powerWatts: null },
];

const FIRST_NAMES = [
  'ana',
  'carlos',
  'elena',
  'luc',
  'claire',
  'lukas',
  'mia',
  'piotr',
  'kasia',
  'jvalle',
] as const;

export function buildFleet(deviceCount: number, rng: () => number): SimulatedDevice[] {
  const devices: SimulatedDevice[] = [];

  for (let i = 0; i < deviceCount; i += 1) {
    const seq = i + 1;
    const country = COUNTRY_PROFILES[i % COUNTRY_PROFILES.length]!;
    const city = country.cityCodes[Math.floor(rng() * country.cityCodes.length)]!;
    const cpu = CPU_PROFILES[Math.floor(rng() * CPU_PROFILES.length)]!;
    const displayCount = rng() < 0.35 ? 2 : 1;
    const displays: DisplayProfile[] = [];

    for (let d = 0; d < displayCount; d += 1) {
      displays.push(DISPLAY_PROFILES[Math.floor(rng() * DISPLAY_PROFILES.length)]!);
    }

    const padded = String(seq).padStart(4, '0');
    const user = FIRST_NAMES[i % FIRST_NAMES.length]!;

    devices.push({
      id: `dev-${padded}`,
      name: `LT-${city}-${padded}`,
      user,
      country,
      cpu,
      displays,
    });
  }

  return devices;
}
