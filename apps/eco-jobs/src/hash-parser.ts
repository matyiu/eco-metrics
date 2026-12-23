import type {
  DeviceMonthlyConsolidationDelta,
  DisplaySpec,
  EnergyDelta,
  PrinterMonthlyConsolidationDelta,
  TenantDailyConsolidationDelta,
  UserPrintMonthlyConsolidationDelta,
} from '@eco-metrics/domain';

export const FLUSHING_MARKER = ':flushing:';

export type ParsedEcoKey =
  | {
      readonly kind: 'device';
      readonly clientId: string;
      readonly month: string;
      readonly deviceId: string;
    }
  | {
      readonly kind: 'daily';
      readonly clientId: string;
      readonly date: string;
      readonly month: string;
    }
  | {
      readonly kind: 'printer';
      readonly clientId: string;
      readonly month: string;
      readonly printerNameNormalized: string;
    }
  | {
      readonly kind: 'user_print';
      readonly clientId: string;
      readonly month: string;
      readonly deviceUser: string;
    };

export function isFlushingKey(key: string): boolean {
  return key.includes(FLUSHING_MARKER);
}

export function stripFlushingSuffix(key: string): string {
  const index = key.indexOf(FLUSHING_MARKER);
  return index === -1 ? key : key.slice(0, index);
}

export function parseEcoKey(key: string): ParsedEcoKey | null {
  const baseKey = stripFlushingSuffix(key);
  const parts = baseKey.split(':');
  if (parts[0] !== 'eco' || parts.length < 4) {
    return null;
  }

  const metric = parts[1];
  const clientId = parts[2]!;

  if (metric === 'devices' && parts.length >= 5) {
    return {
      kind: 'device',
      clientId,
      month: parts[3]!,
      deviceId: parts.slice(4).join(':'),
    };
  }

  if (metric === 'daily' && parts.length === 4) {
    const date = parts[3]!;
    return {
      kind: 'daily',
      clientId,
      date,
      month: date.slice(0, 7),
    };
  }

  if (metric === 'printers' && parts.length >= 5) {
    return {
      kind: 'printer',
      clientId,
      month: parts[3]!,
      printerNameNormalized: parts.slice(4).join(':'),
    };
  }

  if (metric === 'user_prints' && parts.length >= 5) {
    return {
      kind: 'user_print',
      clientId,
      month: parts[3]!,
      deviceUser: parts.slice(4).join(':'),
    };
  }

  return null;
}

export function parseDeviceHash(
  key: Extract<ParsedEcoKey, { kind: 'device' }>,
  hash: Record<string, string>,
): DeviceMonthlyConsolidationDelta {
  return {
    clientId: key.clientId,
    month: key.month,
    deviceId: key.deviceId,
    ...(hash['deviceName'] !== undefined ? { deviceName: hash['deviceName'] } : {}),
    ...(hash['lastUser'] !== undefined ? { lastUser: hash['lastUser'] } : {}),
    ...(hash['displaysJson'] !== undefined ? { displays: parseDisplaysJson(hash['displaysJson']) } : {}),
    activeSeconds: parseInteger(hash['activeSec']),
    afkSeconds: parseInteger(hash['afkSec']),
    byCountry: extractEnergyByCountry(hash),
  };
}

export function parseDailyHash(
  key: Extract<ParsedEcoKey, { kind: 'daily' }>,
  hash: Record<string, string>,
): TenantDailyConsolidationDelta {
  return {
    clientId: key.clientId,
    date: key.date,
    month: key.month,
    kwhByCountry: extractEnergyByCountry(hash),
    colorPages: parseInteger(hash['colorPages']),
    bwPages: parseInteger(hash['bwPages']),
  };
}

export function parsePrinterHash(
  key: Extract<ParsedEcoKey, { kind: 'printer' }>,
  hash: Record<string, string>,
): PrinterMonthlyConsolidationDelta {
  return {
    clientId: key.clientId,
    month: key.month,
    printerNameNormalized: key.printerNameNormalized,
    ...(hash['printerName'] !== undefined ? { printerName: hash['printerName'] } : {}),
    ...(hash['lastUser'] !== undefined ? { lastUser: hash['lastUser'] } : {}),
    colorPages: parseInteger(hash['colorPages']),
    bwPages: parseInteger(hash['bwPages']),
  };
}

export function parseUserPrintHash(
  key: Extract<ParsedEcoKey, { kind: 'user_print' }>,
  hash: Record<string, string>,
): UserPrintMonthlyConsolidationDelta {
  return {
    clientId: key.clientId,
    month: key.month,
    deviceUser: key.deviceUser,
    colorPages: parseInteger(hash['colorPages']),
    bwPages: parseInteger(hash['bwPages']),
  };
}

function extractEnergyByCountry(hash: Record<string, string>): Record<string, EnergyDelta> {
  const byCountry: Record<string, EnergyDelta> = {};

  for (const [field, rawValue] of Object.entries(hash)) {
    const colonIndex = field.indexOf(':');
    if (colonIndex === -1) continue;

    const metric = field.slice(0, colonIndex);
    const country = field.slice(colonIndex + 1);
    if (!country || (metric !== 'cpuKwh' && metric !== 'displayKwh' && metric !== 'afkKwh')) {
      continue;
    }

    const value = parseFloatSafe(rawValue);
    if (value === 0) continue;

    let entry = byCountry[country];
    if (!entry) {
      entry = { cpuKwh: 0, displayKwh: 0, afkKwh: 0 };
      byCountry[country] = entry;
    }
    entry[metric] += value;
  }

  return byCountry;
}

function parseDisplaysJson(raw: string): DisplaySpec[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DisplaySpec[]) : [];
  } catch {
    return [];
  }
}

function parseInteger(raw: string | undefined): number {
  if (!raw) return 0;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : 0;
}

function parseFloatSafe(raw: string | undefined): number {
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : 0;
}
