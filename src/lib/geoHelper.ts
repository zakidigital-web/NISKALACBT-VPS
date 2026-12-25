export interface ClientGeoCoords {
  lat: number;
  lng: number;
  accuracy: number;
}

/**
 * Attempts to read the browser's GPS coordinates without throwing if unavailable or denied.
 */
export function tryGetBrowserGeolocation(timeoutMs = 3500): Promise<ClientGeoCoords | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 }
    );
  });
}
