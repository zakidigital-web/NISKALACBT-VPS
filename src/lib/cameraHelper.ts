export interface CameraRequestResult {
  stream: MediaStream | null;
  errorMessage: string | null;
  isInsecureContext: boolean;
}

type LegacyNavigator = Navigator & {
  getUserMedia?: (
    constraints: MediaStreamConstraints,
    successCallback: (stream: MediaStream) => void,
    errorCallback: (error: unknown) => void
  ) => void;
  webkitGetUserMedia?: (
    constraints: MediaStreamConstraints,
    successCallback: (stream: MediaStream) => void,
    errorCallback: (error: unknown) => void
  ) => void;
  mozGetUserMedia?: (
    constraints: MediaStreamConstraints,
    successCallback: (stream: MediaStream) => void,
    errorCallback: (error: unknown) => void
  ) => void;
};

async function getUserMediaWithFallback(constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }

  const legacyNav = (typeof navigator !== 'undefined' ? navigator : {}) as LegacyNavigator;
  const legacyGetUserMedia =
    legacyNav.getUserMedia || legacyNav.webkitGetUserMedia || legacyNav.mozGetUserMedia;

  if (!legacyGetUserMedia) {
    throw new Error('MEDIA_DEVICES_UNAVAILABLE');
  }

  return new Promise<MediaStream>((resolve, reject) => {
    legacyGetUserMedia.call(legacyNav, constraints, resolve, reject);
  });
}

export function isLiveCameraSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.mediaDevices?.getUserMedia === 'function') return true;
  const legacyNav = navigator as LegacyNavigator;
  return Boolean(
    legacyNav.getUserMedia || legacyNav.webkitGetUserMedia || legacyNav.mozGetUserMedia
  );
}

/**
 * Requests a video MediaStream with graceful constraint fallbacks for Brave,
 * desktop webcams (which may reject `facingMode: 'environment'`), and mobile browsers.
 */
export async function requestCameraStream(options: {
  facingMode?: 'user' | 'environment';
  width?: number;
  height?: number;
}): Promise<CameraRequestResult> {
  const { facingMode = 'user', width, height } = options;
  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  if (!isLiveCameraSupported()) {
    if (!isSecure) {
      return {
        stream: null,
        isInsecureContext: true,
        errorMessage:
          'Browser memblokir kamera live pada koneksi HTTP non-localhost (misalnya IP Wi-Fi). Gunakan tombol Potret Kamera / Upload Foto QR, atau buka alamat HTTPS server.',
      };
    }
    return {
      stream: null,
      isInsecureContext: false,
      errorMessage:
        'Akses kamera live diblokir atau tidak tersedia di browser ini (periksa izin kamera atau Brave Shields).',
    };
  }

  const videoConstraints: MediaTrackConstraints = {
    facingMode: { ideal: facingMode },
    ...(width ? { width: { ideal: width } } : {}),
    ...(height ? { height: { ideal: height } } : {}),
  };

  try {
    const stream = await getUserMediaWithFallback({ video: videoConstraints, audio: false });
    return { stream, errorMessage: null, isInsecureContext: false };
  } catch (firstErr) {
    const errName = firstErr instanceof Error ? firstErr.name : '';
    // Retry with minimal constraint when desktop/Brave rejects facingMode or dimensions
    if (
      errName === 'OverconstrainedError' ||
      errName === 'NotFoundError' ||
      errName === 'AbortError' ||
      errName === 'TypeError'
    ) {
      try {
        const fallbackStream = await getUserMediaWithFallback({ video: true, audio: false });
        return { stream: fallbackStream, errorMessage: null, isInsecureContext: false };
      } catch (secondErr) {
        return mapCameraError(secondErr, isSecure);
      }
    }
    return mapCameraError(firstErr, isSecure);
  }
}

function mapCameraError(err: unknown, isSecure: boolean): CameraRequestResult {
  const errName = err instanceof Error ? err.name : '';
  if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
    return {
      stream: null,
      isInsecureContext: !isSecure,
      errorMessage:
        'Izin kamera ditolak oleh browser. Klik ikon gembok/kamera di bilah alamat (atau matikan pemblokiran kamera di Brave Shields) lalu izinkan kamera.',
    };
  }
  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return {
      stream: null,
      isInsecureContext: false,
      errorMessage: 'Perangkat kamera tidak ditemukan atau sedang dipakai aplikasi lain.',
    };
  }
  if (!isSecure) {
    return {
      stream: null,
      isInsecureContext: true,
      errorMessage:
        'Kamera live memerlukan koneksi aman (HTTPS atau localhost). Gunakan Potret Kamera / Upload Foto QR atau buka URL HTTPS.',
    };
  }
  return {
    stream: null,
    isInsecureContext: false,
    errorMessage: 'Kamera tidak dapat diakses pada peramban ini. Gunakan Upload/Potret Foto QR.',
  };
}
