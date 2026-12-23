import {
  buildStaticEmissionFactorSeed,
  STATIC_EMISSION_FACTORS,
  STATIC_EMISSION_FACTOR_SOURCE,
  type CarbonIntensityPort,
  type EmissionFactor,
} from '@eco-metrics/domain';

const DEFAULT_STATIC_ENTRY =
  STATIC_EMISSION_FACTORS.find((entry) => entry.countryCode === 'DEFAULT') ?? {
    countryCode: 'DEFAULT',
    gCo2ePerKwh: 450,
    mgRadioactivePerKwh: 0.2,
  };

export class StaticCarbonIntensityProvider implements CarbonIntensityPort {
  async fetchMonthlyFactors(
    month: string,
    countryCodes?: readonly string[],
  ): Promise<readonly EmissionFactor[]> {
    const seed = buildStaticEmissionFactorSeed(month);
    if (!countryCodes || countryCodes.length === 0) {
      return seed;
    }

    const byCountry = new Map(seed.map((factor) => [factor.countryCode, factor]));
    const requested = new Set(countryCodes.map((code) => code.trim().toUpperCase()).filter(Boolean));
    requested.add('DEFAULT');

    const result: EmissionFactor[] = [];
    for (const countryCode of requested) {
      const existing = byCountry.get(countryCode);
      if (existing) {
        result.push(existing);
      } else {
        result.push({
          countryCode,
          month,
          gCo2ePerKwh: DEFAULT_STATIC_ENTRY.gCo2ePerKwh,
          mgRadioactivePerKwh: DEFAULT_STATIC_ENTRY.mgRadioactivePerKwh,
          status: 'provisional',
          source: STATIC_EMISSION_FACTOR_SOURCE,
        });
      }
    }

    return result;
  }
}
