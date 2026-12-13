import { useEffect, useRef, useState, useCallback } from "react";
import { authApi } from "@/api/auth";
import { useAuth } from "@/context/AuthContext";

const resolveDevWsHost = (rawUrl: string): string => {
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
    // ignore URL parse error
  }
  return rawUrl;
};

const getWsBaseUrl = (): string => {
  if (typeof window !== "undefined") {
    const custom = localStorage.getItem("custom_api_server");
    if (custom) {
      const wsProto = custom.startsWith("https") ? "wss:" : "ws:";
      const clean = custom.replace(/^https?:\/\//, "").replace(/\/api\/v1\/?$/, "").replace(/\/+$/, "");
      return `${wsProto}//${clean}/ws`;
    }
  }

  const envWsUrl = import.meta.env.VITE_WS_BASE_URL;
  if (envWsUrl && envWsUrl.trim()) {
    return resolveDevWsHost(envWsUrl.trim().replace(/\/+$/, ""));
  }

  const envApiUrl = import.meta.env.VITE_API_BASE_URL;
  if (envApiUrl && envApiUrl.trim()) {
    const trimmedApi = resolveDevWsHost(envApiUrl.trim());
    const wsProto = trimmedApi.startsWith("https") ? "wss:" : "ws:";
    const clean = trimmedApi.replace(/^https?:\/\//, "").replace(/\/api\/v1\/?$/, "").replace(/\/+$/, "");
    return `${wsProto}//${clean}/ws`;
  }

  if (typeof window !== "undefined" && window.location) {
    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const { hostname, host } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${wsProto}//${host}/ws`;
    }
  }

  return "ws://127.0.0.1:8000/ws";
};

interface RealtimeSocketOptions {
  channel: "teacher" | "student";
  onMessage?: (data: any) => void;
  enabled?: boolean;
}

export function useRealtimeSocket({ channel, onMessage, enabled = true }: RealtimeSocketOptions) {
  const { isAuthenticated } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptsRef = useRef(0);

  const onMessageRef = useRef(onMessage);
  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!isAuthenticated || !enabled) {
      setIsConnected(false);
      return;
    }

    let cancelled = false;
    let activeWs: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleReconnect = () => {
      if (cancelled) return;
      const delay = Math.min(2000 * Math.pow(1.5, reconnectAttemptsRef.current), 30000);
      reconnectAttemptsRef.current += 1;
      reconnectTimer = setTimeout(() => {
        if (!cancelled) connect();
      }, delay);
    };

    const connect = async () => {
      if (cancelled) return;
      if (activeWs && (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING)) {
        return;
      }

      try {
        const ticketRes = await authApi.getWsTicket(channel);
        if (!ticketRes.ticket || cancelled) return;

        const wsBase = getWsBaseUrl();
        const wsUrl = `${wsBase}/${channel}?ticket=${encodeURIComponent(ticketRes.ticket)}`;
        const ws = new WebSocket(wsUrl);
        activeWs = ws;
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            // Safe close AFTER handshake completes to avoid Chrome "closed before connection is established" console error
            try {
              ws.close(1000, "Component unmounted");
            } catch {}
            return;
          }
          setIsConnected(true);
          reconnectAttemptsRef.current = 0;
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(event.data);
            setLastMessage(parsed);
            if (onMessageRef.current) {
              onMessageRef.current(parsed);
            }
          } catch (e) {
            console.error("Failed to parse WS frame:", e);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (activeWs === ws) {
            activeWs = null;
          }
          if (!cancelled) {
            setIsConnected(false);
            scheduleReconnect();
          }
        };

        ws.onerror = () => {
          if (!cancelled && ws.readyState === WebSocket.OPEN) {
            try {
              ws.close();
            } catch {}
          }
        };
      } catch {
        if (!cancelled) {
          scheduleReconnect();
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      setIsConnected(false);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      if (activeWs) {
        const ws = activeWs;
        activeWs = null;
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.close(1000, "Cleanup");
          } catch {}
        } else if (ws.readyState === WebSocket.CONNECTING) {
          // Close cleanly right after handshake opens instead of mid-handshake
          ws.onopen = () => {
            try {
              ws.close(1000, "Cleanup after connect");
            } catch {}
          };
        }
      }
    };
  }, [channel, enabled, isAuthenticated]);

  const send = useCallback((data: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(typeof data === "string" ? data : JSON.stringify(data));
    }
  }, []);

  return { isConnected, lastMessage, send };
}
