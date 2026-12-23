import type { EmissionFactor } from '../emission-factors.js';

export interface CarbonIntensityPort {
  fetchMonthlyFactors(
    month: string,
    countryCodes?: readonly string[],
  ): Promise<readonly EmissionFactor[]>;
}
