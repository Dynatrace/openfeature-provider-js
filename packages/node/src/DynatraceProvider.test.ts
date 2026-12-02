import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LOG_PREFIX } from '../../shared/src/logger';
import { ProviderEvents } from '@openfeature/server-sdk';
import { DynatraceProvider } from './DynatraceProvider';
import {
  TEST_FLAG_JSON,
  VALID_SERVER_KEY,
  SSE_URL,
  ROTATED_SSE_URL,
  flagJsonWithSse,
  createCdnFetch,
  FakeEventSource,
  type CdnResponse,
} from './testFixtures';

const logger = {} as any;

function createMockFetch(handlers: {
  initialBody?: string;
  initialStatus?: number;
  onPoll?: (pollIndex: number) => { status: number; body?: string };
}): typeof fetch {
  let cdnCallCount = 0;
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'POST' && url.includes('/v1/metrics')) {
      return new Response(null, { status: 202 });
    }

    cdnCallCount++;
    if (cdnCallCount === 1) {
      const status = handlers.initialStatus ?? 200;
      return new Response(handlers.initialBody ?? TEST_FLAG_JSON, {
        status,
        headers: { ETag: '"v1"' },
      });
    }
    const pollIndex = cdnCallCount - 2;
    const poll = handlers.onPoll?.(pollIndex) ?? { status: 304 };
    return new Response(poll.body ?? null, {
      status: poll.status,
      headers: poll.body != null ? { ETag: `"v${cdnCallCount}"` } : {},
    });
  }) as typeof fetch;
}

describe('DynatraceProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('metadata.name is dynatrace', () => {
    expect(new DynatraceProvider(VALID_SERVER_KEY).metadata.name).toBe('dynatrace');
  });

  it('runsOn is server', () => {
    expect(new DynatraceProvider(VALID_SERVER_KEY).runsOn).toBe('server');
  });

  it('reads the SDK key and origins from env vars when omitted', () => {
    const env: Record<string, string> = {
      DT_FM_SDK_KEY: VALID_SERVER_KEY,
      DT_FM_CONFIG_ORIGIN: 'https://cdn.example.com',
    };
    const provider = new DynatraceProvider(undefined, undefined, { env: (name) => env[name] });
    expect(provider.cdnUrl).toBe(`https://cdn.example.com/server/${VALID_SERVER_KEY}.json`);
  });

  it('fails construction without an SDK key in code or env', () => {
    expect(() => new DynatraceProvider(undefined, undefined, { env: () => undefined })).toThrow('DT_FM_SDK_KEY');
  });

  it('returns PROVIDER_NOT_READY before initialize', async () => {
    const provider = new DynatraceProvider(VALID_SERVER_KEY);
    const result = await provider.resolveBooleanEvaluation('my-bool', false, { targetingKey: 'u1' }, logger);
    expect(result.errorCode).toBe('PROVIDER_NOT_READY');
  });

  it('initializes and evaluates flags from CDN config', async () => {
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: createMockFetch({}) });

    await provider.initialize();

    const result = await provider.resolveBooleanEvaluation('my-bool', false, { targetingKey: 'u1' }, logger);
    expect(result.value).toBe(true);
    expect(provider.state).toBe('READY');

    await provider.onClose();
  });

  it('stays closed when onClose runs during initialize', async () => {
    let release: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(() => pending) as unknown as typeof fetch;
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: fetchMock, pollIntervalMs: 10 });

    const initializing = provider.initialize();
    await provider.onClose();
    release!(new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v1"' } }));
    await initializing;

    expect(provider.state).toBe('NOT_READY');
    // A poller started here would be unreachable, so onClose could never stop it.
    await vi.advanceTimersByTimeAsync(50);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('leaves no poller behind when a second initialize overtakes the first', async () => {
    // OpenFeature re-initializes an instance that was replaced and then set again, so the
    // first initialize() can still be awaiting the CDN when the second one starts.
    let releaseFirst: (value: Response) => void;
    const first = new Promise<Response>((resolve) => {
      releaseFirst = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => first)
      .mockImplementation(async () => new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v2"' } }));
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: fetchMock as unknown as typeof fetch,
        pollIntervalMs: 10,
      },
    );

    const stale = provider.initialize();
    await provider.onClose();
    const current = provider.initialize();
    releaseFirst!(new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v1"' } }));
    await Promise.all([stale, current]);

    await provider.onClose();
    const callsAfterClose = fetchMock.mock.calls.length;

    // A poller started by the superseded initialize() would keep polling past onClose().
    await vi.advanceTimersByTimeAsync(50);
    expect(fetchMock.mock.calls.length).toBe(callsAfterClose);
  });

  it('makes the first poll conditional on the configuration loaded at initialize', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(TEST_FLAG_JSON, {
          status: 200,
          headers: { ETag: '"v1"', 'Last-Modified': 'Wed, 01 Jan 2025 00:00:00 GMT' },
        }),
    ) as unknown as typeof fetch;
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: fetchMock, pollIntervalMs: 10 });

    await provider.initialize();
    await vi.advanceTimersByTimeAsync(15);

    const pollHeaders = (vi.mocked(fetchMock).mock.calls[1]?.[1]?.headers ?? new Headers()) as Headers;
    expect(pollHeaders.get('If-None-Match')).toBe('"v1"');
    expect(pollHeaders.get('If-Modified-Since')).toBe('Wed, 01 Jan 2025 00:00:00 GMT');

    await provider.onClose();
  });

  it('can be initialized again after onClose', async () => {
    // The CDN answers a conditional request with 304, which initialize() cannot accept,
    // so a fresh lifecycle has to drop the previous one's validators.
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Headers | undefined;
      if (headers?.get('If-None-Match') != null) {
        return new Response(null, { status: 304 });
      }
      return new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v1"' } });
    }) as unknown as typeof fetch;
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: fetchMock, pollIntervalMs: 10 });

    await provider.initialize();
    // Let one poll land so the fetcher commits the validators from that body.
    await vi.advanceTimersByTimeAsync(15);
    await provider.onClose();
    await provider.initialize();

    expect(provider.state).toBe('READY');
    const result = await provider.resolveBooleanEvaluation('my-bool', false, { targetingKey: 'u1' }, logger);
    expect(result.value).toBe(true);

    await provider.onClose();
  });

  it('does not leave the first poller running when initialize runs again without onClose', async () => {
    const fetchMock = vi.fn(
      async () => new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v1"' } }),
    ) as unknown as typeof fetch;
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: fetchMock, pollIntervalMs: 10 });

    await provider.initialize(); // starts the first poller
    await provider.initialize(); // must stop the first before starting the second
    await provider.onClose();

    const callsAfterClose = (fetchMock as any).mock.calls.length;
    await vi.advanceTimersByTimeAsync(100);
    expect((fetchMock as any).mock.calls.length).toBe(callsAfterClose);
  });

  it('throws when initial CDN fetch fails', async () => {
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: createMockFetch({ initialStatus: 404, initialBody: '' }),
      },
    );

    await expect(provider.initialize()).rejects.toThrow('initial CDN fetch returned HTTP 404');
  });

  it('keeps polling after a failed initial fetch and recovers on the first good tick', async () => {
    // providers.md 5: a failed initialization still starts the poll timer, since with no
    // config there is no SSE URL and the next tick is the only thing that can recover it.
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount++;
      return callCount === 1
        ? new Response('', { status: 404 })
        : new Response(TEST_FLAG_JSON, { status: 200, headers: { ETag: '"v1"' } });
    }) as typeof fetch;

    const readyEvents: unknown[] = [];
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: fetchMock, pollIntervalMs: 10 });
    provider.events.addHandler(ProviderEvents.Ready, (details) => readyEvents.push(details));

    await expect(provider.initialize()).rejects.toThrow('initial CDN fetch returned HTTP 404');
    expect(provider.state).toBe('NOT_READY');

    await vi.advanceTimersByTimeAsync(15);

    expect(provider.state).toBe('READY');
    expect(readyEvents).toHaveLength(1);

    const result = await provider.resolveBooleanEvaluation('my-bool', false, { targetingKey: 'u1' }, logger);
    expect(result.value).toBe(true);

    await provider.onClose();
  });

  it('throws when initial CDN body is empty', async () => {
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: createMockFetch({ initialBody: '' }),
      },
    );

    await expect(provider.initialize()).rejects.toThrow('initial CDN response body was empty');
  });

  it('transitions to STALE when polling fails', async () => {
    const staleEvents: unknown[] = [];
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: createMockFetch({
          onPoll: () => ({ status: 404 }),
        }),
        pollIntervalMs: 500,
        gracePeriodMs: 5_000,
      },
    );
    provider.events.addHandler(ProviderEvents.Stale, (details) => staleEvents.push(details));

    await provider.initialize();

    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(100);

    expect(provider.state).toBe('STALE');
    expect(staleEvents.length).toBeGreaterThan(0);

    await provider.onClose();
  });

  it('transitions STALE to ERROR after grace period', async () => {
    const errorEvents: unknown[] = [];
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: createMockFetch({
          onPoll: () => ({ status: 404 }),
        }),
        pollIntervalMs: 500,
        gracePeriodMs: 50,
      },
    );
    provider.events.addHandler(ProviderEvents.Error, (details) => errorEvents.push(details));

    await provider.initialize();
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(50);

    expect(provider.state).toBe('ERROR');
    expect(errorEvents.length).toBeGreaterThan(0);

    await provider.onClose();
  });

  it('still evaluates flags while STALE', async () => {
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      {
        fetch: createMockFetch({
          onPoll: () => ({ status: 404 }),
        }),
        pollIntervalMs: 500,
        gracePeriodMs: 5_000,
      },
    );

    await provider.initialize();
    await vi.advanceTimersByTimeAsync(500);

    const result = await provider.resolveBooleanEvaluation('my-bool', false, { targetingKey: 'u1' }, logger);
    expect(result.value).toBe(true);
    expect(provider.state).toBe('STALE');

    await provider.onClose();
  });

  it('onClose is idempotent', async () => {
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: createMockFetch({}) });

    await provider.initialize();
    await provider.onClose();
    await provider.onClose();
    expect(provider.state).toBe('NOT_READY');
  });

  it('makes a concurrent onClose await the same shutdown', async () => {
    let releaseMetrics: (value: Response) => void;
    const metricsPosted = new Promise<Response>((resolve) => {
      releaseMetrics = resolve;
    });
    const metricsFetch = vi.fn(() => metricsPosted) as unknown as typeof fetch;
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch: createMockFetch({}), metricsFetch });

    await provider.initialize();
    const hook = provider.hooks[0];
    hook.finally?.(
      { flagKey: 'my-bool' } as any,
      {
        flagKey: 'my-bool',
        value: true,
        reason: 'STATIC',
        variant: 'on',
        flagMetadata: { version: '1741780800' },
      } as any,
    );

    const first = provider.onClose();
    let secondSettled = false;
    const second = provider.onClose().then(() => {
      secondSettled = true;
    });

    await vi.advanceTimersByTimeAsync(0);
    // The metrics POST is still on the wire, so neither caller may observe a closed provider.
    expect(secondSettled).toBe(false);

    releaseMetrics!(new Response(null, { status: 202 }));
    await Promise.all([first, second]);

    expect(secondSettled).toBe(true);
    expect(provider.state).toBe('NOT_READY');
  });

  it('records metrics when the flag set version is numeric', async () => {
    const numericVersionBody = TEST_FLAG_JSON.replace('"version":"1741780800"', '"version":1741780800');
    const fetch = createMockFetch({ initialBody: numericVersionBody });
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch, metricsFetch: fetch });

    await provider.initialize();
    const hook = provider.hooks[0];
    hook.finally?.(
      { flagKey: 'my-bool' } as any,
      {
        flagKey: 'my-bool',
        value: true,
        reason: 'STATIC',
        variant: 'on',
        flagMetadata: { version: 1741780800 },
      } as any,
    );

    await provider.onClose();

    // A numeric version must not leave the gate empty, which would drop every evaluation.
    const metricsPost = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (call) => (call[1] as RequestInit).method === 'POST',
    );
    expect(metricsPost).toBeDefined();
    expect(String((metricsPost![1] as RequestInit).body)).toContain('my-bool');
  });

  it('never passes the SDK key to the logger', async () => {
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const provider = new DynatraceProvider(VALID_SERVER_KEY, { logger }, { fetch: createMockFetch({}) });

    await provider.initialize();
    // Anything the network stack reports can carry the CDN URL, which embeds the key.
    provider.hooks[0].error?.({ flagKey: 'my-bool' } as any, new Error(`failed for ${VALID_SERVER_KEY}`), {} as any);
    await provider.onClose();

    const logged = Object.values(logger)
      .flatMap((level) => level.mock.calls)
      .flat()
      .filter((arg): arg is string => typeof arg === 'string');
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.some((line) => line.includes(VALID_SERVER_KEY))).toBe(false);
    expect(logged.some((line) => line.includes('polling'))).toBe(true);
  });

  it('exposes a metrics hook', () => {
    const provider = new DynatraceProvider(VALID_SERVER_KEY);
    expect(provider.hooks).toHaveLength(1);
  });

  it('routes provider diagnostics to a supplied logger', async () => {
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const fetch = createMockFetch({});
    const provider = new DynatraceProvider(VALID_SERVER_KEY, { logger }, { fetch, metricsFetch: fetch });

    await provider.initialize();
    await provider.onClose();

    expect(logger.info).toHaveBeenCalledWith(LOG_PREFIX, expect.stringContaining('initialized'));
    expect(logger.info).toHaveBeenCalledWith(LOG_PREFIX, 'shutting down');
  });

  it('flushes evaluation metrics on close', async () => {
    const fetch = createMockFetch({});
    const provider = new DynatraceProvider(VALID_SERVER_KEY, {}, { fetch, metricsFetch: fetch });

    await provider.initialize();

    const hook = provider.hooks[0];
    hook.finally?.(
      { flagKey: 'my-bool' } as any,
      {
        flagKey: 'my-bool',
        value: true,
        reason: 'STATIC',
        variant: 'on',
        flagMetadata: { version: '1741780700' },
      } as any,
    );

    await provider.onClose();

    const metricsCalls = (fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(metricsCalls.length).toBeGreaterThan(0);
    const body = JSON.parse(String(metricsCalls[0][1]?.body));
    expect(body.sdkType).toBe('server');
    expect(body.version).toBe('1741780800');
    // flag version differs from the set version and is still counted
    expect(body.evaluations).toEqual(
      expect.arrayContaining([expect.objectContaining({ flagKey: 'my-bool', count: 1, version: '1741780700' })]),
    );
  });

  it('starts the metrics flusher even when the initial fetch fails', async () => {
    const flusher = {
      start: vi.fn(),
      onRecord: vi.fn(),
      enqueueSealedBatch: vi.fn(),
      triggerFlush: vi.fn(),
      shutdown: vi.fn(async () => {}),
    };
    const provider = new DynatraceProvider(
      VALID_SERVER_KEY,
      {},
      { fetch: createMockFetch({ initialStatus: 404, initialBody: '' }), metricsFlusher: flusher as any },
    );

    await expect(provider.initialize()).rejects.toThrow('initial CDN fetch returned HTTP 404');

    // _startPolling runs on the failed-init recovery path, and that is what must start the flusher
    expect(flusher.start).toHaveBeenCalled();

    await provider.onClose();
  });
});

const LM_1 = 'Wed, 01 Jan 2025 00:00:00 GMT';
const LM_2 = 'Wed, 01 Jan 2025 00:01:00 GMT';

/** counts CDN GETs, ignoring metrics POSTs */
function countCdnCalls(fetchMock: unknown): number {
  return vi.mocked(fetchMock as typeof fetch).mock.calls.filter(([, init]) => init?.method !== 'POST').length;
}

function createSseProvider(
  responses: CdnResponse[],
  options: { disableSse?: boolean } = {},
  internals: Record<string, unknown> = {},
) {
  const sources: FakeEventSource[] = [];
  const urls: string[] = [];
  const eventSourceFactory = vi.fn((url: string) => {
    urls.push(url);
    const source = new FakeEventSource();
    sources.push(source);
    return source;
  });
  const fetchMock = createCdnFetch(responses);
  const provider = new DynatraceProvider(VALID_SERVER_KEY, options, {
    fetch: fetchMock,
    eventSourceFactory,
    pollIntervalMs: 100,
    pollIntervalSseConnectedMs: 10_000,
    ...internals,
  } as any);
  return { provider, sources, urls, eventSourceFactory, fetch: internals.fetch ?? fetchMock };
}

describe('DynatraceProvider SSE', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the stream the config advertises and relaxes the poll cadence on connect', async () => {
    const { provider, sources, urls } = createSseProvider([{ body: flagJsonWithSse(), lastModified: LM_1 }]);

    await provider.initialize();
    expect(urls).toEqual([SSE_URL]);

    sources[0].onopen?.({});
    // relaxed cadence is 10s here, so the 100ms tick no longer fires
    await vi.advanceTimersByTimeAsync(500);
    expect(provider.state).toBe('READY');

    await provider.onClose();
    expect(sources[0].closed).toBe(true);
  });

  it('runs polling-only when the config advertises no stream', async () => {
    const { provider, eventSourceFactory } = createSseProvider([{ body: TEST_FLAG_JSON, lastModified: LM_1 }]);

    await provider.initialize();

    expect(eventSourceFactory).not.toHaveBeenCalled();
    await provider.onClose();
  });

  it('runs polling-only when SSE is disabled', async () => {
    const { provider, eventSourceFactory } = createSseProvider([{ body: flagJsonWithSse(), lastModified: LM_1 }], {
      disableSse: true,
    });

    await provider.initialize();

    expect(eventSourceFactory).not.toHaveBeenCalled();
    await provider.onClose();
  });

  it('re-fetches on refetchConfig and emits the changed keys', async () => {
    const base = JSON.parse(flagJsonWithSse());
    const changed = JSON.stringify({
      ...base,
      metadata: { version: '1741780801' },
      flags: { ...base.flags, 'my-bool': { ...base.flags['my-bool'], defaultVariant: 'off' } },
    });
    const { provider, sources } = createSseProvider([
      { body: flagJsonWithSse(), lastModified: LM_1 },
      { body: changed, lastModified: LM_2 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});

    const onChanged = vi.fn();
    provider.events.addHandler(ProviderEvents.ConfigurationChanged, onChanged);

    sources[0].onmessage?.({ data: JSON.stringify({ type: 'refetchConfig', lastModified: 1_735_689_660 }) });
    await vi.advanceTimersByTimeAsync(0);

    expect(onChanged).toHaveBeenCalledOnce();
    expect(onChanged.mock.calls[0][0].flagsChanged).toContain('my-bool');
    const result = await provider.resolveBooleanEvaluation('my-bool', true, { targetingKey: 'u1' }, logger);
    expect(result.value).toBe(false);

    await provider.onClose();
  });

  it('ignores a message type it does not handle', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(), lastModified: LM_1 },
      { status: 304 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});
    const callsBefore = (fetch as any).mock.calls.length;

    sources[0].onmessage?.({ data: JSON.stringify({ type: 'refetchEvaluation' }) });
    await vi.advanceTimersByTimeAsync(0);

    expect((fetch as any).mock.calls.length).toBe(callsBefore);
    await provider.onClose();
  });

  it('re-fetches even for a message announcing a config no newer than the one in force', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(), lastModified: LM_2 },
      { status: 304 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(0);
    const callsBefore = (fetch as any).mock.calls.length;

    // LM_1 is older than the LM_2 config already applied
    sources[0].onmessage?.({ data: JSON.stringify({ type: 'refetchConfig', lastModified: Date.parse(LM_1) / 1000 }) });
    await vi.advanceTimersByTimeAsync(0);

    expect((fetch as any).mock.calls.length).toBe(callsBefore + 1);
    await provider.onClose();
  });

  it('stays READY and tightens the poll cadence when the stream drops', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(), lastModified: LM_1 },
      { status: 304 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(0);

    const onStale = vi.fn();
    const onReady = vi.fn();
    provider.events.addHandler(ProviderEvents.Stale, onStale);
    provider.events.addHandler(ProviderEvents.Ready, onReady);
    const callsBefore = (fetch as any).mock.calls.length;

    sources[0].onerror?.({ message: 'socket hang up' });
    await vi.advanceTimersByTimeAsync(350);

    // 100ms disconnected cadence: 3 ticks
    expect((fetch as any).mock.calls.length).toBe(callsBefore + 3);
    expect(provider.state).toBe('READY');
    expect(onStale).not.toHaveBeenCalled();
    // a silent STALE would show up as a recovery
    expect(onReady).not.toHaveBeenCalled();
    await provider.onClose();
  });

  it('goes STALE when a fetch fails while the stream is connected', async () => {
    const { provider, sources } = createSseProvider([{ body: flagJsonWithSse(), lastModified: LM_1 }, { status: 500 }]);
    await provider.initialize();
    sources[0].onopen?.({});

    const onStale = vi.fn();
    provider.events.addHandler(ProviderEvents.Stale, onStale);

    sources[0].onmessage?.({ data: JSON.stringify({ type: 'refetchConfig' }) });
    await vi.advanceTimersByTimeAsync(1_000);

    expect(provider.state).toBe('STALE');
    expect(onStale).toHaveBeenCalledOnce();
    await provider.onClose();
  });

  it('pulls a catch-up fetch on each connect and reconnect', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(), lastModified: LM_1 },
      { status: 304 },
    ]);
    await provider.initialize();
    const callsBefore = (fetch as any).mock.calls.length;

    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(0);
    expect((fetch as any).mock.calls.length).toBe(callsBefore + 1);

    sources[0].onerror?.({ message: 'socket hang up' });
    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(0);
    expect((fetch as any).mock.calls.length).toBe(callsBefore + 2);
    await provider.onClose();
  });

  it('reconnects to the new URL when the config rotates the stream', async () => {
    const { provider, sources, urls } = createSseProvider([
      { body: flagJsonWithSse(SSE_URL), lastModified: LM_1 },
      { body: flagJsonWithSse(ROTATED_SSE_URL, '1741780801'), lastModified: LM_2 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});

    await vi.advanceTimersByTimeAsync(10_000);

    expect(urls).toEqual([SSE_URL, ROTATED_SSE_URL]);
    expect(sources[0].closed).toBe(true);
    expect(sources[1].closed).toBe(false);
    await provider.onClose();
  });

  it('polls at the disconnected cadence while a rotated stream has yet to connect', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(SSE_URL), lastModified: LM_1 },
      { body: flagJsonWithSse(ROTATED_SSE_URL, '1741780801'), lastModified: LM_2 },
      { status: 304 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(10_000);
    sources[1].onerror?.({ message: 'refused' });

    const callsBefore = countCdnCalls(fetch);
    await vi.advanceTimersByTimeAsync(1_000);

    // 100ms cadence, not the 10s one
    expect(countCdnCalls(fetch) - callsBefore).toBeGreaterThanOrEqual(5);
    await provider.onClose();
  });

  it('polls at the disconnected cadence once the config stops advertising a stream', async () => {
    const { provider, sources, fetch } = createSseProvider([
      { body: flagJsonWithSse(SSE_URL), lastModified: LM_1 },
      { body: TEST_FLAG_JSON, lastModified: LM_2 },
      { status: 304 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sources[0].closed).toBe(true);

    const callsBefore = countCdnCalls(fetch);
    await vi.advanceTimersByTimeAsync(1_000);

    // 100ms cadence, not the 10s one
    expect(countCdnCalls(fetch) - callsBefore).toBeGreaterThanOrEqual(5);
    await provider.onClose();
  });

  it('keeps the connection when the config re-advertises the same URL', async () => {
    const { provider, sources, urls } = createSseProvider([
      { body: flagJsonWithSse(SSE_URL), lastModified: LM_1 },
      { body: flagJsonWithSse(SSE_URL, '1741780801'), lastModified: LM_2 },
    ]);
    await provider.initialize();
    sources[0].onopen?.({});

    await vi.advanceTimersByTimeAsync(10_000);

    expect(urls).toEqual([SSE_URL]);
    expect(sources[0].closed).toBe(false);
    await provider.onClose();
  });

  it('drops the previous lifecycle stream when re-initialized', async () => {
    const { provider, sources, urls } = createSseProvider([{ body: flagJsonWithSse(), lastModified: LM_1 }]);
    await provider.initialize();
    sources[0].onopen?.({});

    await provider.onClose();
    await provider.initialize();

    expect(urls).toEqual([SSE_URL, SSE_URL]);
    expect(sources[0].closed).toBe(true);
    await provider.onClose();
  });
});
