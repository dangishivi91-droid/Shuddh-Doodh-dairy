import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL } from "./apiConfig";

export function useApi() {
  const request = useCallback(async (resource, options = {}) => {
    const headers = new Headers(options.headers);
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${API_BASE_URL}/api/${resource.replace(/^\/+|\/+$/g, "")}/`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      let detail = `Request failed (${response.status}).`;
      try {
        const body = await response.json();
        detail = body.detail || Object.values(body).flat().join(" ") || detail;
      } catch {
        // Keep the HTTP status message when the server does not return JSON.
      }
      throw new Error(detail);
    }

    return response.status === 204 ? null : response.json();
  }, []);

  return { request };
}

export function useApiList(resource) {
  const { request } = useApi();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await request(resource);
      if (!Array.isArray(result)) {
        throw new Error(`The ${resource} API did not return a list.`);
      }
      setData(result);
      return result;
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    } finally {
      setLoading(false);
    }
  }, [request, resource]);

  useEffect(() => {
    let active = true;
    request(resource)
      .then((result) => {
        if (!Array.isArray(result)) {
          throw new Error(`The ${resource} API did not return a list.`);
        }
        if (active) {
          setData(result);
          setError("");
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [request, resource]);

  return { data, setData, loading, error, reload };
}
