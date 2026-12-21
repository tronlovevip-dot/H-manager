import {
  type GithubReleaseApiPayload,
  type ParsedGithubOtaRelease,
  normalizeGithubRepoSlug,
  parseGithubReleaseToOtaInput,
} from '../utils/githubOtaParser';

const GITHUB_OTA_REPO_STORAGE_KEY = 'nitro_ota_github_repo_v1';

export function getSavedGithubOtaRepo(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return '';
    }
    return window.localStorage.getItem(GITHUB_OTA_REPO_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveGithubOtaRepo(rawInput: string): string {
  const normalized = normalizeGithubRepoSlug(rawInput);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GITHUB_OTA_REPO_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
  return normalized;
}

/**
 * Fetches the latest published GitHub Release via GitHub's CORS-enabled REST API
 * (`https://api.github.com/repos/<owner>/<repo>/releases/latest`) and converts it
 * into a validated OTA update input for Firebase Client SDK registration.
 */
export async function fetchLatestGithubOtaRelease(
  repoInput: string
): Promise<ParsedGithubOtaRelease & { repoSlug: string }> {
  const repoSlug = normalizeGithubRepoSlug(repoInput);
  const endpoint = `https://api.github.com/repos/${repoSlug}/releases/latest`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });
  } catch {
    throw new Error(
      'تعذر الاتصال بـ GitHub API. تحقق من اتصال الإنترنت أو صلاحية الوصول للمستودع.'
    );
  }

  if (response.status === 404) {
    throw new Error(
      `لم يُعثر على أي إصدار منشور (Releases) في المستودع ${repoSlug}، أو أن المستودع خاص (Private).`
    );
  }

  if (response.status === 403 || response.status === 429) {
    throw new Error(
      'تم تجاوز حد الطلبات المؤقت من GitHub API. حاول مجدداً بعد دقيقة.'
    );
  }

  if (!response.ok) {
    throw new Error(`فشل جلب التحديث من GitHub (رمز الحالة ${response.status}).`);
  }

  const releaseJson = (await response.json()) as GithubReleaseApiPayload;
  const parsed = parseGithubReleaseToOtaInput(releaseJson);

  if (!parsed.hasApk) {
    const fallbackApkUrl = await discoverLatestGithubApkUrl(repoSlug);
    if (fallbackApkUrl) {
      return {
        ...parsed,
        input: {
          ...parsed.input,
          apkUrl: fallbackApkUrl,
        },
        hasApk: true,
        repoSlug,
      };
    }
  }

  return {
    ...parsed,
    repoSlug,
  };
}

async function discoverLatestGithubApkUrl(repoSlug: string): Promise<string | null> {
  const candidateEndpoints = [
    `https://api.github.com/repos/${repoSlug}/releases/tags/android-apk-latest`,
    `https://api.github.com/repos/${repoSlug}/releases?per_page=10`,
  ];

  for (const url of candidateEndpoints) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const body = (await res.json()) as GithubReleaseApiPayload | GithubReleaseApiPayload[];
      const releases = Array.isArray(body) ? body : [body];
      for (const rel of releases) {
        if (!rel || rel.draft) continue;
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const apkAsset = assets.find((asset) => {
          const name = asset?.name?.trim().toLowerCase() ?? '';
          const dl = asset?.browser_download_url?.trim() ?? '';
          return name.endsWith('.apk') && dl.startsWith('https://');
        });
        if (apkAsset?.browser_download_url) {
          return apkAsset.browser_download_url.trim();
        }
      }
    } catch {
      // Ignore fallback discovery failure and proceed with OTA-only release
    }
  }
  return null;
}
