import { FleetSimulator } from './fleet/FleetSimulator.js';

const clientId = process.env['DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const targetUrl = process.env['SIMULATOR_TARGET_URL'] ?? 'http://localhost:3001/v1/telemetry/events';
const deviceCount = readPositiveInt('SIMULATOR_DEVICE_COUNT', 25);
const intervalSeconds = readPositiveInt('SIMULATOR_INTERVAL_SECONDS', 5);
const runOnce = process.argv.includes('--once');

const simulator = new FleetSimulator({
  clientId,
  deviceCount,
  intervalSeconds: 300,
});

let stopping = false;
let timer: NodeJS.Timeout | undefined;

async function emitBatch(): Promise<void> {
  const emissions = simulator.nextBatch();
  let accepted202 = 0;
  let rateLimited429 = 0;
  let failed = 0;
  let vpn = 0;
  let duplicate = 0;
  let invalid = 0;

  for (const emission of emissions) {
    if (emission.kind === 'vpn') vpn += 1;
    if (emission.kind === 'duplicate') duplicate += 1;
    if (emission.kind === 'invalid') invalid += 1;

    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(emission.payload),
      });

      if (response.status === 202) {
        accepted202 += 1;
      } else if (response.status === 429) {
        rateLimited429 += 1;
      } else {
        failed += 1;
        console.warn(`[device-simulator] unexpected HTTP ${response.status} from gateway`);
      }
    } catch (error) {
      failed += 1;
      console.error('[device-simulator] failed to reach gateway:', error);
    }
  }

  console.log(
    `[device-simulator] batch sent to ${targetUrl}: total=${emissions.length} (vpn=${vpn}, duplicate=${duplicate}, invalid=${invalid}) -> 202=${accepted202}, 429=${rateLimited429}, failed=${failed}`,
  );
}

function shutdown(): void {
  if (stopping) return;
  stopping = true;
  if (timer) clearInterval(timer);
}

process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});

async function main(): Promise<void> {
  await emitBatch();

  if (runOnce) {
    shutdown();
    return;
  }

  timer = setInterval(() => {
    if (!stopping) {
      void emitBatch().catch((error: unknown) => {
        console.error('[device-simulator] failed to emit batch:', error);
      });
    }
  }, intervalSeconds * 1000);
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

main().catch((error: unknown) => {
  console.error('[device-simulator] fatal error:', error);
  shutdown();
  process.exit(1);
});
