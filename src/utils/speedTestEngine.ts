export type SpeedTestPhase = 'idle' | 'ping' | 'download' | 'upload' | 'complete' | 'error';

export interface SpeedQualityRating {
  label: string;
  tier: 'ultra' | 'excellent' | 'good' | 'fair' | 'slow';
  color: string;
}

export interface SpeedTestProgress {
  phase: SpeedTestPhase;
  progressPercent: number;
  liveMbps: number;
  pingMs: number | null;
  jitterMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  samples: number[];
  serverLabel: string;
  quality: SpeedQualityRating | null;
  errorMessage?: string;
}

export function calculateMbps(bytes: number, durationMs: number): number {
  if (!Number.isFinite(bytes) || !Number.isFinite(durationMs) || bytes <= 0 || durationMs <= 0) {
    return 0;
  }
  const mbps = (bytes * 8) / (durationMs * 1000);
  return Math.round(mbps * 100) / 100;
}

export function calculateJitterMs(latenciesMs: number[]): number {
  const valid = latenciesMs.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length < 2) return 0;
  let totalDiff = 0;
  for (let i = 1; i < valid.length; i++) {
    totalDiff += Math.abs(valid[i] - valid[i - 1]);
  }
  return Math.round((totalDiff / (valid.length - 1)) * 10) / 10;
}

export function formatMbpsDisplay(mbps: number | null): string {
  if (mbps === null || !Number.isFinite(mbps) || mbps < 0) return '0.0';
  if (mbps >= 100) return Math.round(mbps).toString();
  if (mbps >= 10) return mbps.toFixed(1);
  return mbps.toFixed(2);
}

export function mapMbpsToGaugeRatio(mbps: number, maxScaleMbps = 100): number {
  if (!Number.isFinite(mbps) || mbps <= 0 || maxScaleMbps <= 0) return 0;
  const clamped = Math.min(mbps, maxScaleMbps);
  const ratio = Math.log10(1 + clamped * 0.99) / Math.log10(1 + maxScaleMbps * 0.99);
  return Math.max(0, Math.min(1, Math.round(ratio * 1000) / 1000));
}

export interface GaugeArcGeometry {
  radius: number;
  cx: number;
  cy: number;
  startAngle: number;
  endAngle: number;
  arcLength: number;
  dashOffset: number;
  tipX: number;
  tipY: number;
  trackPath: string;
  ticks: Array<{
    value: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    labelX: number;
    labelY: number;
  }>;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(2)),
    y: Number((cy + r * Math.sin(rad)).toFixed(2)),
  };
}

export function describeSpeedGaugeArc(mbps: number, maxScaleMbps = 100): GaugeArcGeometry {
  const cx = 120;
  const cy = 114;
  const radius = 88;
  const startAngle = -120;
  const endAngle = 120;
  const sweepDeg = endAngle - startAngle;
  const ratio = mapMbpsToGaugeRatio(mbps, maxScaleMbps);
  const arcLength = Number(((2 * Math.PI * radius * sweepDeg) / 360).toFixed(2));
  const dashOffset = Number((arcLength * (1 - ratio)).toFixed(2));
  const currentAngle = startAngle + sweepDeg * ratio;

  const startPt = polarToCartesian(cx, cy, radius, startAngle);
  const endPt = polarToCartesian(cx, cy, radius, endAngle);
  const tipPt = polarToCartesian(cx, cy, radius, currentAngle);
  const trackPath = `M ${startPt.x} ${startPt.y} A ${radius} ${radius} 0 1 1 ${endPt.x} ${endPt.y}`;

  const scaleMarks = [0, 2, 5, 10, 25, 50, 100];
  const ticks = scaleMarks.map((val) => {
    const tickRatio = mapMbpsToGaugeRatio(val, maxScaleMbps);
    const ang = startAngle + sweepDeg * tickRatio;
    const inner = polarToCartesian(cx, cy, radius - 10, ang);
    const outer = polarToCartesian(cx, cy, radius - 4, ang);
    const labelPt = polarToCartesian(cx, cy, radius - 19, ang);
    return {
      value: val,
      x1: inner.x,
      y1: inner.y,
      x2: outer.x,
      y2: outer.y,
      labelX: labelPt.x,
      labelY: labelPt.y,
    };
  });

  return {
    radius,
    cx,
    cy,
    startAngle,
    endAngle,
    arcLength,
    dashOffset,
    tipX: tipPt.x,
    tipY: tipPt.y,
    trackPath,
    ticks,
  };
}

export function classifySpeedQuality(downloadMbps: number, pingMs: number | null): SpeedQualityRating {
  if (downloadMbps >= 30 && (pingMs === null || pingMs <= 60)) {
    return { label: 'فائق السرعة', tier: 'ultra', color: '#00F0FF' };
  }
  if (downloadMbps >= 12 && (pingMs === null || pingMs <= 90)) {
    return { label: 'ممتاز', tier: 'excellent', color: '#10b981' };
  }
  if (downloadMbps >= 4) {
    return { label: 'جيد', tier: 'good', color: '#0ea5e9' };
  }
  if (downloadMbps >= 1.2) {
    return { label: 'متوسط', tier: 'fair', color: '#f59e0b' };
  }
  return { label: 'ضعيف', tier: 'slow', color: '#ef4444' };
}

async function timedHttpPing(url: string, parentSignal: AbortSignal, timeoutMs = 2000): Promise<number> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  parentSignal.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const start = performance.now();
  try {
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}t=${Date.now()}_${Math.random()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('HTTP probe failed');
    await res.arrayBuffer();
    return Math.max(1, Math.round((performance.now() - start) * 10) / 10);
  } finally {
    window.clearTimeout(timer);
    parentSignal.removeEventListener('abort', onAbort);
  }
}

async function streamDownloadBytes(
  url: string,
  signal: AbortSignal,
  onChunk: (chunkBytes: number) => void
): Promise<number> {
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}t=${Date.now()}_${Math.random()}`, {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
  if (!res.ok) throw new Error('Download stream failed');

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        onChunk(value.byteLength);
      }
    }
    return total;
  }

  const buf = await res.arrayBuffer();
  onChunk(buf.byteLength);
  return buf.byteLength;
}

function runXhrUpload(
  url: string,
  payload: Uint8Array,
  signal: AbortSignal,
  onProgressBytes: (loaded: number, elapsedMs: number) => void
): Promise<{ bytes: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    const start = performance.now();
    let settled = false;

    const cleanup = () => {
      signal.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      if (!settled) {
        settled = true;
        xhr.abort();
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      }
    };

    signal.addEventListener('abort', handleAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.loaded > 0) {
        onProgressBytes(ev.loaded, Math.max(1, performance.now() - start));
      }
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const durationMs = Math.max(1, performance.now() - start);
      resolve({ bytes: payload.byteLength, durationMs });
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Upload request failed'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Upload timed out'));
    };

    xhr.timeout = 4500;
    const sep = url.includes('?') ? '&' : '?';
    xhr.open('POST', `${url}${sep}t=${Date.now()}`, true);
    xhr.send(new Blob([payload.slice().buffer]));
  });
}

export async function runRealSpeedTest(
  signal: AbortSignal,
  onUpdate: (state: SpeedTestProgress) => void
): Promise<SpeedTestProgress> {
  const cfPingUrl = 'https://speed.cloudflare.com/__down?bytes=0';
  const cfDownloadUrl = 'https://speed.cloudflare.com/__down?bytes=2000000';
  const cfUploadUrl = 'https://speed.cloudflare.com/__up';
  const localProbeUrl = `${window.location.origin}/net-probe.dat`;
  const localPingUrl = `${window.location.origin}/`;

  let useExternal = true;
  let serverLabel = 'خادم الإنترنت · Cloudflare';

  const state: SpeedTestProgress = {
    phase: 'ping',
    progressPercent: 5,
    liveMbps: 0,
    pingMs: null,
    jitterMs: null,
    downloadMbps: null,
    uploadMbps: null,
    samples: [],
    serverLabel,
    quality: null,
  };
  onUpdate({ ...state });

  const latencies: number[] = [];
  try {
    const firstPing = await timedHttpPing(cfPingUrl, signal, 1800);
    latencies.push(firstPing);
  } catch (err) {
    if (signal.aborted) throw err;
    useExternal = false;
    serverLabel = 'بوابة الشبكة المحلية';
    state.serverLabel = serverLabel;
  }

  const activePingUrl = useExternal ? cfPingUrl : localPingUrl;
  const totalPings = 4;
  for (let i = latencies.length; i < totalPings; i++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const rtt = await timedHttpPing(activePingUrl, signal, 1800);
      latencies.push(rtt);
    } catch {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    state.progressPercent = Math.round(((i + 1) / totalPings) * 20);
    if (latencies.length > 0) {
      state.pingMs = Math.round(Math.min(...latencies));
      state.jitterMs = calculateJitterMs(latencies);
    }
    onUpdate({ ...state });
  }

  const finalPing = latencies.length > 0 ? Math.round(Math.min(...latencies)) : 1;
  const finalJitter = calculateJitterMs(latencies);
  state.pingMs = finalPing;
  state.jitterMs = finalJitter;
  state.phase = 'download';
  state.progressPercent = 24;
  state.samples = [];
  onUpdate({ ...state });

  let totalDownBytes = 0;
  const downStart = performance.now();
  const downSamples: number[] = [];
  let lastSampleTime = downStart;
  let bytesSinceSample = 0;

  const downTargetMs = useExternal ? 2800 : 1600;
  const downIterations = useExternal ? 2 : 6;
  const downloadSourceUrl = useExternal ? cfDownloadUrl : localProbeUrl;

  for (let pass = 0; pass < downIterations; pass++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (performance.now() - downStart > downTargetMs && totalDownBytes > 0) break;

    try {
      await streamDownloadBytes(downloadSourceUrl, signal, (chunkBytes) => {
        totalDownBytes += chunkBytes;
        bytesSinceSample += chunkBytes;
        const now = performance.now();
        const elapsedTotal = Math.max(1, now - downStart);
        const instantElapsed = now - lastSampleTime;

        const avgMbps = calculateMbps(totalDownBytes, elapsedTotal);
        if (instantElapsed >= 90 || bytesSinceSample >= 65536) {
          const instantMbps = calculateMbps(bytesSinceSample, Math.max(1, instantElapsed));
          downSamples.push(instantMbps);
          if (downSamples.length > 18) downSamples.shift();
          lastSampleTime = now;
          bytesSinceSample = 0;
          state.liveMbps = instantMbps;
          state.downloadMbps = avgMbps;
          state.samples = [...downSamples];
          state.progressPercent = Math.min(
            62,
            24 + Math.round(((pass + 1) / downIterations) * 38)
          );
          onUpdate({ ...state });
        }
      });
    } catch {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!useExternal) {
        const fallbackBytes = await streamDownloadBytes(localPingUrl, signal, (b) => {
          totalDownBytes += b;
        });
        if (fallbackBytes === 0) break;
      } else {
        break;
      }
    }
  }

  const totalDownDuration = Math.max(1, performance.now() - downStart);
  const finalDownloadMbps = calculateMbps(totalDownBytes, totalDownDuration);
  if (downSamples.length === 0 && finalDownloadMbps > 0) {
    downSamples.push(finalDownloadMbps);
  }
  state.downloadMbps = finalDownloadMbps;
  state.liveMbps = finalDownloadMbps;
  state.progressPercent = 64;
  state.phase = 'upload';
  state.samples = [...downSamples];
  onUpdate({ ...state });

  const uploadChunkSize = useExternal ? 512 * 1024 : 256 * 1024;
  const uploadPayload = new Uint8Array(uploadChunkSize);
  for (let i = 0; i < uploadPayload.length; i += 64) {
    uploadPayload[i] = (i * 31) & 0xff;
  }

  const uploadUrl = useExternal ? cfUploadUrl : localPingUrl;
  const upSamples: number[] = [...downSamples];
  let totalUpBytes = 0;
  const upStart = performance.now();
  const upPasses = useExternal ? 2 : 3;

  for (let pass = 0; pass < upPasses; pass++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const result = await runXhrUpload(uploadUrl, uploadPayload, signal, (loaded, elapsed) => {
        const currentMbps = calculateMbps(totalUpBytes + loaded, Math.max(1, performance.now() - upStart));
        const passMbps = calculateMbps(loaded, elapsed);
        upSamples.push(passMbps);
        if (upSamples.length > 18) upSamples.shift();
        state.liveMbps = currentMbps;
        state.uploadMbps = currentMbps;
        state.samples = [...upSamples];
        state.progressPercent = Math.min(96, 65 + Math.round(((pass + 0.5) / upPasses) * 30));
        onUpdate({ ...state });
      });
      totalUpBytes += result.bytes;
    } catch {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const fallbackStart = performance.now();
        await fetch(`${uploadUrl}${uploadUrl.includes('?') ? '&' : '?'}u=${Date.now()}`, {
          method: 'POST',
          cache: 'no-store',
          body: new Blob([uploadPayload.slice().buffer]),
          signal,
        });
        totalUpBytes += uploadPayload.byteLength;
        const passMbps = calculateMbps(
          uploadPayload.byteLength,
          Math.max(1, performance.now() - fallbackStart)
        );
        upSamples.push(passMbps);
        state.liveMbps = passMbps;
        state.uploadMbps = passMbps;
        state.samples = [...upSamples];
        onUpdate({ ...state });
      } catch {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        break;
      }
    }
  }

  const totalUpDuration = Math.max(1, performance.now() - upStart);
  const finalUploadMbps =
    totalUpBytes > 0 ? calculateMbps(totalUpBytes, totalUpDuration) : 0;

  state.uploadMbps = finalUploadMbps;
  state.liveMbps = finalDownloadMbps;
  state.phase = 'complete';
  state.progressPercent = 100;
  state.quality = classifySpeedQuality(finalDownloadMbps, finalPing);
  onUpdate({ ...state });

  return { ...state };
}
