import {
  createElement,
  lazy,
  type ComponentProps,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';

export function isDynamicImportError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk|chunkloaderror|unable to preload css/i.test(
    message
  );
}

export async function runDynamicImportWithRetry<T>(
  factory: () => Promise<T>,
  options: { retries?: number; retryDelayMs?: number } = {}
): Promise<T> {
  const retries = Math.max(0, options.retries ?? 2);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 350);

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await factory();
    } catch (err) {
      lastError = err;
      if (attempt < retries && isDynamicImportError(err)) {
        if (retryDelayMs > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, retryDelayMs * (attempt + 1));
          });
        }
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export type PreloadableLazyComponent<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  T extends ComponentType<any>,
> = ComponentType<ComponentProps<T>> & {
  preload: () => Promise<{ default: T }>;
};

/**
 * Resilient wrapper around `React.lazy`:
 * 1. Automatically retries transient dynamic-import / chunk-load failures before tripping ErrorBoundary.
 * 2. Clears the rejected `React.lazy` & preload caches on failure so ErrorBoundary's "إعادة المحاولة" button
 *    performs a genuine fresh module import instead of re-throwing a permanently rejected promise.
 * 3. Exposes `.preload()` sharing the exact same single promise so idle/pointer-down warming never
 *    double-fetches and eliminates skeleton flashes on first section open.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  options: { retries?: number; retryDelayMs?: number } = {}
): PreloadableLazyComponent<T> {
  let currentLazy: LazyExoticComponent<T> | null = null;
  let pendingPromise: Promise<{ default: T }> | null = null;

  const loadModule = (): Promise<{ default: T }> => {
    if (!pendingPromise) {
      const nextPromise = runDynamicImportWithRetry(factory, options).catch(
        (err) => {
          if (pendingPromise === nextPromise) {
            pendingPromise = null;
          }
          throw err;
        }
      );
      pendingPromise = nextPromise;
    }
    return pendingPromise;
  };

  const ensureLazy = (): LazyExoticComponent<T> => {
    if (!currentLazy) {
      const nextLazy = lazy(() =>
        loadModule().catch((err) => {
          if (currentLazy === nextLazy) {
            currentLazy = null;
          }
          throw err;
        })
      );
      currentLazy = nextLazy;
    }
    return currentLazy;
  };

  function LazyRetryWrapper(props: ComponentProps<T>) {
    const LazyComponent = ensureLazy();
    return createElement(LazyComponent, props);
  }

  LazyRetryWrapper.displayName = 'LazyWithRetry';
  LazyRetryWrapper.preload = (): Promise<{ default: T }> => {
    ensureLazy();
    return loadModule();
  };

  return LazyRetryWrapper;
}
