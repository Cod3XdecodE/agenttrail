import type { ApiError } from '../../../shared/types';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function handle<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* réponse non JSON */
  }
  if (!res.ok) {
    const err = body as ApiError | null;
    throw new ApiRequestError(err?.error ?? `Erreur ${res.status}`, res.status, err?.details);
  }
  return body as T;
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiRequestError('Serveur AgentTrail injoignable. Vérifiez qu’il est lancé.', 0);
  }
  return handle<T>(res);
}

export async function apiSend<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiRequestError('Serveur AgentTrail injoignable. Vérifiez qu’il est lancé.', 0);
  }
  return handle<T>(res);
}

/** Envoie un fichier avec suivi de progression (XHR pour disposer de l'événement upload.progress). */
export function uploadFile<T>(file: File, onProgress: (ratio: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/import');
    xhr.setRequestHeader('Content-Type', 'application/x-ndjson');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignoré */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else if (xhr.status === 422 && body) resolve(body as T);
      else reject(new ApiRequestError((body as ApiError | null)?.error ?? `Erreur ${xhr.status}`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiRequestError('Serveur AgentTrail injoignable.', 0));
    xhr.send(file);
  });
}

export const enc = encodeURIComponent;
