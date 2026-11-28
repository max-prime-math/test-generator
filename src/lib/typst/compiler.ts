/** Browser facade: all Typst WASM initialization and compilation runs in a worker. */
import { prepareImages, scanImageRefs, type PreviewImage } from './image-shadow';
import { formatError } from './diagnostics';
import { perf } from '../perf-diagnostics';
import type { CompilerRequest, CompilerResponse, PreparedDocument } from './worker-protocol';
import { themePreviewImages, themePreviewStrokes } from './image-theme';
export { parseTypstError, findDelimiterIssues } from './diagnostics';

export interface CompileResult { pdfUrl?: string; error?: string }
/** `cancelled` means a newer request from the same consumer replaced this one before it compiled. */
export interface SvgResult { svg?: string; values?: unknown[]; error?: string; cancelled?: boolean; compilerUnavailable?: boolean }
export interface PreviewOptions { consumer?: string; images?: readonly PreviewImage[]; priority?: 'interactive'; selector?: string }

let worker: Worker | undefined;
let sequence = 0;
const inWorker = new Map<number, { resolve: (response: CompilerResponse) => void; reject: (reason: Error) => void }>();
class CompilerUnavailable extends Error {}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('./compiler.worker.ts', import.meta.url), { type: 'module' });
  worker = instance;
  let responded = false;
  const failed = (error: Error) => {
    if (worker !== instance) return;
    instance.terminate();
    worker = undefined;
    for (const request of inWorker.values()) request.reject(error);
    inWorker.clear();
  };
  instance.onerror = (event) => {
    const message = event.message || 'The preview worker could not start.';
    failed(responded ? new Error(message) : new CompilerUnavailable(message));
  };
  instance.onmessageerror = () => failed(new Error('Could not read the preview worker response.'));
  instance.onmessage = ({ data }: MessageEvent<CompilerResponse>) => {
    if (data.compilerUnavailable) {
      failed(new CompilerUnavailable(data.error || 'The preview compiler could not start.'));
      return;
    }
    responded = true;
    const request = inWorker.get(data.id);
    if (!request) return;
    inWorker.delete(data.id);
    if (data.resetWorker) {
      instance.terminate();
      worker = undefined;
    }
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data);
  };
  return instance;
}

function send(kind: CompilerRequest['kind'], document?: PreparedDocument, selector?: string): Promise<CompilerResponse> {
  return new Promise((resolve, reject) => {
    const instance = getWorker();
    const id = ++sequence;
    inWorker.set(id, { resolve, reject });
    try {
      instance.postMessage({ id, kind, document, selector } satisfies CompilerRequest,
        document?.images.map(image => image.bytes.buffer as ArrayBuffer) ?? []);
    } catch (error) {
      inWorker.delete(id);
      reject(error);
    }
  });
}

// ── Scheduling ───────────────────────────────────────────────────────────────
// Jobs wait here, not in the worker, so a consumer's obsolete preview can be
// dropped before its images are read or compiled. One job runs at a time. PDF
// and batch jobs have no consumer and are never replaced.
interface Waiter { consumer?: string; priority?: PreviewOptions['priority']; resolve: (response: CompilerResponse | null) => void; reject: (reason: Error) => void }
interface Job { kind: CompilerRequest['kind']; source?: string; selector?: string; images?: readonly PreviewImage[]; waiters: Waiter[] }
const queue: Job[] = [];
let running: Job | null = null;

function schedule(kind: CompilerRequest['kind'], source?: string, consumer?: string, selector?: string, images?: readonly PreviewImage[], priority?: PreviewOptions['priority']): Promise<CompilerResponse | null> {
  return new Promise((resolve, reject) => {
    if (consumer) cancelQueued(consumer);
    const waiter: Waiter = { consumer, priority, resolve, reject };
    // Identical queued or running work is shared rather than compiled twice.
    const same = kind === 'svg' ? [running, ...queue].find(job => job?.kind === kind && job.source === source && job.images === images && job.selector === selector) : undefined;
    if (same) same.waiters.push(waiter);
    else queue.push({ kind, source, selector, images, waiters: [waiter] });
    perf.gauge('Preview queue length', queue.length);
    void pump();
  });
}

/** Resolve a consumer's queued (not yet started) request as cancelled. Its running request, and every other consumer's, is untouched. */
export function cancelPreview(consumer: string): void { cancelQueued(consumer); }

function cancelQueued(consumer: string): void {
  for (let index = queue.length - 1; index >= 0; index--) {
    const job = queue[index];
    const kept = job.waiters.filter(waiter => {
      if (waiter.consumer !== consumer) return true;
      waiter.resolve(null);
      perf.count('Preview: obsolete requests skipped');
      return false;
    });
    job.waiters = kept;
    if (!kept.length) queue.splice(index, 1);
  }
}

async function pump(): Promise<void> {
  if (running) return;
  // A question being inspected should not wait behind queued whole-test renders.
  const interactive = queue.findIndex(job => job.waiters.some(waiter => waiter.priority === 'interactive'));
  const [job] = queue.splice(interactive < 0 ? 0 : interactive, 1);
  if (!job) return;
  running = job;
  const done = perf.start(`Compile (${job.kind}) in worker`);
  try {
    const request = async () => send(job.kind, job.source === undefined ? undefined : await prepare(job.source, job.images), job.selector);
    let response: CompilerResponse;
    try {
      response = await request();
    } catch (error) {
      if (!(error instanceof CompilerUnavailable)) throw error;
      // A failed import stays failed for the worker's lifetime. A fresh worker
      // can recover from transient network errors without reloading the test.
      response = await request();
    }
    done();
    for (const waiter of job.waiters) waiter.resolve(response);
  } catch (error) {
    for (const waiter of job.waiters) waiter.reject(error instanceof Error ? error : new Error(String(error)));
  } finally {
    running = null;
    void pump();
  }
}

// Resolve only the requested images on the UI side, where the existing image
// store handles workspace names and case matching. Never send the whole bank.
async function prepare(source: string, suppliedImages: readonly PreviewImage[] = []): Promise<PreparedDocument> {
  const mountedImages: PreparedDocument['images'] = [];
  const prepared = await prepareImages({
    resetShadow() {},
    mapShadow(path, bytes) { mountedImages.push({ path, bytes }); },
  }, source, suppliedImages);
  return { source: prepared.source, images: mountedImages, missingImages: prepared.missingImages };
}

export async function ensureInitialized(): Promise<void> {
  await schedule('initialize');
}

export async function compile(source: string): Promise<CompileResult> {
  try {
    const response = await schedule('pdf', source);
    if (!response?.bytes?.length) return { error: 'Compiler produced no output.' };
    return { pdfUrl: URL.createObjectURL(new Blob([response.bytes.buffer as ArrayBuffer], { type: 'application/pdf' })) };
  } catch (error) {
    return { error: error instanceof CompilerUnavailable ? 'The print compiler could not load. Reload TestGen and try again.' : formatError(error) };
  }
}

/** The `value` of every element matching `selector` in the compiled document. */
export async function queryValues<T>(source: string, selector: string): Promise<T[]> {
  const response = await schedule('query', source, undefined, selector);
  return (response?.values ?? []) as T[];
}

export async function compileMultiple(sources: string[]): Promise<{ name: string; bytes: Uint8Array }[]> {
  await ensureInitialized();
  const results: { name: string; bytes: Uint8Array }[] = [];
  for (let i = 0; i < sources.length; i++) {
    try {
      const response = await schedule('pdf', sources[i]);
      if (response?.bytes?.length) results.push({ name: `question-${String(i + 1).padStart(2, '0')}.pdf`, bytes: response.bytes });
    } catch { /* Preserve bulk export's behavior of skipping failed questions. */ }
  }
  return results;
}

// Image-free previews can be reused without maintaining a second image-version
// index. Image previews always reread assets so replacements cannot go stale.
const svgCache = new Map<string, { svg: string; values?: unknown[] }>();
let cacheCharacters = 0;
const MAX_CACHE_CHARACTERS = 4_000_000;

let consumers = 0;
/** A stable identity for one preview surface; its newer requests replace its queued older ones. */
export function previewConsumer(name: string): string { return `${name}#${++consumers}`; }

export async function compileSvg(source: string, options: PreviewOptions = {}): Promise<SvgResult> {
  const cacheable = scanImageRefs(source).length === 0;
  const key = options.selector ? options.selector + '\0' + source : source;
  const cached = cacheable ? svgCache.get(key) : undefined;
  if (cached) {
    if (options.consumer) cancelQueued(options.consumer);
    svgCache.delete(key);
    svgCache.set(key, cached);
    perf.count('Preview: cache hits');
    return cached;
  }
  try {
    const response = await schedule('svg', source, options.consumer, options.selector, options.images, options.priority);
    if (!response) return { cancelled: true };
    if (!response.svg) return { error: 'Compiler produced no output.' };
    const svg = themePreviewImages(themePreviewStrokes(response.svg, source), source);
    const result = { svg, values: response.values };
    if (cacheable && !svgCache.has(key) && key.length + svg.length <= MAX_CACHE_CHARACTERS) {
      svgCache.set(key, result);
      cacheCharacters += key.length + svg.length;
      while (svgCache.size > 24 || cacheCharacters > MAX_CACHE_CHARACTERS) {
        const oldest = svgCache.keys().next().value!;
        cacheCharacters -= oldest.length + svgCache.get(oldest)!.svg.length;
        svgCache.delete(oldest);
      }
    }
    return result;
  } catch (error) {
    return { error: formatError(error), compilerUnavailable: error instanceof CompilerUnavailable };
  }
}

/** Test and diagnostics hook: queued jobs and whether one is running. */
export function previewQueueState(): { queued: number; running: boolean } {
  return { queued: queue.length, running: running !== null };
}
