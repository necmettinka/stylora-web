import splitPaths from './split-assets.json';

export async function fetchAsset(path: string, options?: RequestInit): Promise<Response> {
  if (import.meta.env.DEV || !splitPaths.includes(path)) return fetch(path, options);
  const responses = await Promise.all([0, 1].map(index => fetch(path + '.part' + index, options)));
  for (const response of responses) {
    if (!response.ok) return response;
  }
  const parts = await Promise.all(responses.map(response => response.blob()));
  return new Response(new Blob(parts));
}
