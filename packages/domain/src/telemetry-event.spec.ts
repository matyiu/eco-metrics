import { describe, expect, it } from 'vitest';
import { parseTelemetryEvent, TelemetryEventSchema } from './telemetry-event.js';

const validFullEvent = {
  schemaVersion: '1.0' as const,
  eventTime: '2026-12-22T14:55:00.000Z',
  clientId: 'demo-tenant-01',
  device: {
    id: 'dev-0042',
    name: 'LT-MAD-0042',
    user: 'jvalle',
  },
  locationSignals: {
    publicIp: '185.22.14.9',
    timezone: 'Europe/Madrid',
    locale: 'es-ES',
  },
  activity: {
    intervalSeconds: 300,
    activeSeconds: 240,
    afkSeconds: 60,
  },
  hardware: {
    cpu: {
      model: 'Intel Core i7-12700H',
      powerWatts: {
        min: 12.0,
        avg: 28.5,
        max: 54.0,
      },
    },
    displays: [
      {
        model: 'Dell P2422H',
        inches: 23.8,
        powerWatts: 15.0,
      },
    ],
  },
  printing: [
    {
      printerName: 'HP LaserJet Pro M404dn - Planta 2',
      colorPages: 2,
      bwPages: 10,
    },
  ],
};

describe('TelemetryEventSchema', () => {
  it('accepts a full valid TelemetryEvent matching the Phase 1 contract', () => {
    const result = parseTelemetryEvent(validFullEvent);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({
        ...validFullEvent,
        eventTime: new Date(validFullEvent.eventTime),
      });
    }
  });

  it('accepts a minimal valid event with only mandatory fields and applies defaults', () => {
    const minimal = {
      eventTime: '2026-12-22T14:55:00.000Z',
      clientId: 'demo-tenant-01',
      device: {
        id: 'dev-0001',
        name: 'LT-BCN-0001',
        user: 'ana',
      },
    };

    const result = parseTelemetryEvent(minimal);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.schemaVersion).toBe('1.0');
      expect(result.data.printing).toEqual([]);
      expect(result.data.hardware).toBeUndefined();
      expect(result.data.locationSignals).toBeUndefined();
    }
  });

  it('accepts null/omitted optional fields for graceful fallback estimation', () => {
    const withNulls = {
      eventTime: '2026-12-22T15:00:00Z',
      clientId: 'demo-tenant-01',
      device: {
        id: 'dev-0002',
        name: 'LT-PAR-0002',
        user: 'luc',
      },
      locationSignals: {
        publicIp: null,
        timezone: 'Europe/Paris',
        locale: null,
      },
      hardware: {
        cpu: {
          model: 'Apple M3',
          powerWatts: null,
        },
        displays: [
          {
            inches: 27,
            powerWatts: null,
          },
          {
            model: 'LG UltraFine',
            inches: 24,
          },
        ],
      },
    };

    const result = parseTelemetryEvent(withNulls);
    expect(result.ok).toBe(true);
  });

  it.each([
    ['missing eventTime', { ...validFullEvent, eventTime: undefined }],
    ['non-UTC offset eventTime', { ...validFullEvent, eventTime: '2026-12-22T15:55:00+01:00' }],
    ['invalid eventTime string', { ...validFullEvent, eventTime: 'not-a-date' }],
    ['missing clientId', { ...validFullEvent, clientId: undefined }],
    ['empty clientId', { ...validFullEvent, clientId: '' }],
    ['missing device.id', { ...validFullEvent, device: { ...validFullEvent.device, id: '' } }],
    ['missing device.name', { ...validFullEvent, device: { ...validFullEvent.device, name: '' } }],
    ['missing device.user', { ...validFullEvent, device: { ...validFullEvent.device, user: '' } }],
    [
      'unsupported schemaVersion',
      { ...validFullEvent, schemaVersion: '2.0' },
    ],
    [
      'negative cpu avg watts',
      {
        ...validFullEvent,
        hardware: {
          ...validFullEvent.hardware,
          cpu: { ...validFullEvent.hardware.cpu, powerWatts: { min: 0, avg: -5, max: 10 } },
        },
      },
    ],
    [
      'negative print pages',
      {
        ...validFullEvent,
        printing: [{ printerName: 'Printer 1', colorPages: -1, bwPages: 3 }],
      },
    ],
    [
      'non-positive display inches',
      {
        ...validFullEvent,
        hardware: {
          ...validFullEvent.hardware,
          displays: [{ inches: 0, powerWatts: 10 }],
        },
      },
    ],
  ])('rejects invalid payload: %s', (_label, payload) => {
    const result = TelemetryEventSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });
});
