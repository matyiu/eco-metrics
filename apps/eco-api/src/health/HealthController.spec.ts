import { describe, expect, it } from 'vitest';
import { HealthController } from './HealthController.js';

describe('HealthController', () => {
  it('returns ok status for eco-api', () => {
    const controller = new HealthController();
    const result = controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('eco-api');
    expect(() => new Date(result.timestamp).toISOString()).not.toThrow();
  });
});
