import { describe, expect, it } from 'vitest';
import {
  formatCarbon,
  formatEnergy,
  formatHours,
  formatWaste,
  resolveCarbonUnit,
  resolveEnergyUnit,
  resolveWasteUnit,
} from './formatters';

describe('shared formatters', () => {
  describe('formatHours', () => {
    it('formats durations as h m', () => {
      expect(formatHours(0)).toBe('0m');
      expect(formatHours(0.25)).toBe('15m');
      expect(formatHours(1)).toBe('1h');
      expect(formatHours(2.5)).toBe('2h 30m');
      expect(formatHours(1.999)).toBe('2h');
      expect(formatHours(-0.5)).toBe('0m');
    });
  });

  describe('formatCarbon', () => {
    it('uses gCO₂e below 1 kg and kgCO₂e at or above 1 kg', () => {
      expect(formatCarbon(0, { locale: 'en-US' }).text).toBe('0 gCO₂e');
      expect(formatCarbon(0.0045, { locale: 'en-US' }).text).toBe('4.5 gCO₂e');
      expect(formatCarbon(0.25, { locale: 'en-US' }).text).toBe('250 gCO₂e');
      expect(formatCarbon(1, { locale: 'en-US' }).text).toBe('1 kgCO₂e');
      expect(formatCarbon(12.345, { locale: 'en-US' }).text).toBe('12.35 kgCO₂e');
    });

    it('supports explicit shared unit for columns and charts', () => {
      expect(resolveCarbonUnit(0.4)).toBe('gCO₂e');
      expect(resolveCarbonUnit(1.2)).toBe('kgCO₂e');
      expect(formatCarbon(0.05, { unit: 'kgCO₂e', locale: 'en-US' }).text).toBe('0.05 kgCO₂e');
      expect(formatCarbon(1.5, { unit: 'gCO₂e', locale: 'en-US' }).text).toBe('1,500 gCO₂e');
    });
  });

  describe('formatWaste', () => {
    it('scales radioactive waste across mg, g, and kg', () => {
      expect(formatWaste(12.34, { locale: 'en-US' }).text).toBe('12.34 mg');
      expect(formatWaste(1500, { locale: 'en-US' }).text).toBe('1.5 g');
      expect(formatWaste(2_500_000, { locale: 'en-US' }).text).toBe('2.5 kg');
      expect(resolveWasteUnit(999)).toBe('mg');
      expect(resolveWasteUnit(1000)).toBe('g');
      expect(resolveWasteUnit(1_000_000)).toBe('kg');
    });
  });

  describe('formatEnergy', () => {
    it('uses Wh below 1 kWh and kWh at or above 1 kWh', () => {
      expect(formatEnergy(0.045, { locale: 'en-US' }).text).toBe('45 Wh');
      expect(formatEnergy(0.95, { locale: 'en-US' }).text).toBe('950 Wh');
      expect(formatEnergy(1.25, { locale: 'en-US' }).text).toBe('1.25 kWh');
      expect(resolveEnergyUnit(0.5)).toBe('Wh');
      expect(resolveEnergyUnit(1)).toBe('kWh');
    });
  });
});
