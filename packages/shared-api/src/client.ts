const resolveDevLoopbackHost = (rawUrl: string): string => {
  if (typeof window === "undefined" || !window.location?.hostname) {
    return rawUrl;
  }
  const pageHost = window.location.hostname;
  if (!pageHost || pageHost === "localhost" || pageHost === "127.0.0.1") {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      parsed.hostname = pageHost;
      return parsed.toString().replace(/\/+$/, "");
    }
  } catch {
    // ignore URL parse error and use rawUrl
  }
  return rawUrl;
};

export const getApiBaseUrl = (): string => {
  // 1. Check for runtime custom API server override
  if (typeof window !== "undefined") {
    const custom = localStorage.getItem("custom_api_server");
    if (custom) {
      const clean = custom.replace(/\/+$/, "");
      return clean.endsWith("/api/v1") ? clean : `${clean}/api/v1`;
    }
  }

  // 2. Check build-time env variable (automatically adapts loopback dev URLs when opened via LAN/network IP)
  const envUrl = (import.meta as any).env?.VITE_API_BASE_URL;
  if (envUrl && envUrl.trim()) {
    const clean = resolveDevLoopbackHost(envUrl.trim().replace(/\/+$/, ""));
    return clean.endsWith("/api/v1") ? clean : `${clean}/api/v1`;
  }

  // 3. Fallback to current browser origin in reverse-proxy deployments (never guess :8000 in prod)
  if (typeof window !== "undefined" && window.location) {
    const { protocol, hostname, host } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${protocol}//${host}/api/v1`;
    }
  }

  return "http://127.0.0.1:8000/api/v1";
};

export const resolveApiAssetUrl = (path?: string | null): string | undefined => {
  if (!path) return undefined;
  const trimmed = path.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  const apiBase = getApiBaseUrl().replace(/\/+$/, "");
  if (trimmed.startsWith("/api/v1")) {
    return `${apiBase}${trimmed.slice("/api/v1".length)}`;
  }
  return `${apiBase}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
};

export interface RequestOptions extends RequestInit {
  token?: string | null;
}

export async function apiClient<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { token, headers, ...customConfig } = options;

  const storedToken = token !== undefined ? token : (typeof window !== "undefined" ? localStorage.getItem("auth_token") : null);

  const isFormData = typeof FormData !== "undefined" && customConfig.body instanceof FormData;
  const defaultHeaders: Record<string, string> = isFormData
    ? {}
    : {
        "Content-Type": "application/json",
      };

  if (storedToken) {
    defaultHeaders["Authorization"] = `Bearer ${storedToken}`;
  }

  const config: RequestInit = {
    ...customConfig,
    headers: {
      ...defaultHeaders,
      ...(headers as Record<string, string>),
    },
  };

  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  if (!config.signal && typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
    config.signal = (AbortSignal as any).timeout(10000);
  }

  const response = await fetch(url, config);

  if (!response.ok) {
    let errorDetail = "An unexpected error occurred";
    try {
      const errorJson = await response.json();
      if (typeof errorJson.detail === "string") {
        errorDetail = errorJson.detail;
      } else if (Array.isArray(errorJson.detail)) {
        errorDetail = errorJson.detail.map((d: any) => d.msg || JSON.stringify(d)).join(", ");
      } else if (errorJson.message) {
        errorDetail = errorJson.message;
      }
    } catch {
      errorDetail = `${response.status} ${response.statusText}`;
    }
    throw new Error(errorDetail);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

