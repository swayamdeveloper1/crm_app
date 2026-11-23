import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';

export function useFetch<T>(endpoint: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);
    apiRequest(endpoint)
      .then((res) => {
        if (isMounted) setData(res.data as T);
      })
      .catch((err: unknown) => {
        if (isMounted) setError(err instanceof Error ? err.message : 'Request failed');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [endpoint, attempt]);

  return { data, loading, error, reload: () => setAttempt((current) => current + 1) };
}
