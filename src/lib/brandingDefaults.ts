import type { CSSProperties } from 'react';
import type { CbtBgPattern, SchoolBranding } from '../types/cbt';

export const DEFAULT_LOGIN_HERO_IMAGE = '/src/assets/images/hero_smp_cbt_lab_1796355891264.jpg';

export const DEFAULT_SCHOOL_BRANDING: SchoolBranding = {
  appName: 'Niskala CBT SMP',
  schoolName: 'SMP Negeri 1 Nusantara',
  schoolSubtitle: 'Portal Evaluasi Digital SMP · Tahun Ajaran 2026/2027',
  npsn: '20219876',
  schoolAddress: 'Jl. Pendidikan No. 12, Kota Pendidikan',
  academicYear: '2026/2027',
  principalName: 'Drs. Hendra Wijaya',
  schoolLogoUrl: '',
  loginHeroImageUrl: DEFAULT_LOGIN_HERO_IMAGE,
  loginSubheadline: 'Keamanan Evaluasi Akademik Terstandar · Desktop & Mobile',
  loginHeadline: 'Ujian Jujur, Tahan Putus Koneksi, dan Terenkripsi End-to-End',
  loginFormTitle: 'Masuk ke Ruang Ujian & Manajemen CBT',
  loginFormSubtitle:
    'Gunakan NISN/NIP, pindai kode QR pada Kartu Peserta, atau pilih akun demo siap pakai untuk menjelajahi seluruh peran.',
  cardHeaderTitle: 'KARTU PESERTA UJIAN CBT',
  primaryColor: '#0F294D',
  accentColor: '#1D4ED8',
  bgPattern: 'default',
  showDemoAccounts: true,
  showCreatedBy: true,
  leaderboardPageEnabled: true,
  geofenceEnabled: false,
  geofenceLat: null,
  geofenceLng: null,
  geofenceRadiusMeters: 200,
  geofenceAllowedIps: '',
};

export const BG_PATTERN_OPTIONS: Array<{
  id: CbtBgPattern;
  label: string;
  desc: string;
}> = [
  { id: 'default', label: 'Abu Lembut (Standar)', desc: 'Latar belakang standar CBT yang nyaman di mata.' },
  { id: 'plain', label: 'Putih Polos', desc: 'Tampilan bersih putih polos minim distraksi.' },
  { id: 'grid', label: 'Kotak-Kotak (Grid)', desc: 'Pola garis kotak-kotak halus ala kertas milimeter.' },
  { id: 'dots', label: 'Titik-Titik (Dots)', desc: 'Pola titik halus modern & rapi.' },
  { id: 'gradient', label: 'Gradasi Tema Sekolah', desc: 'Gradasi lembut mengikuti warna identitas sekolah.' },
];

export function getBrandingBackgroundStyle(branding?: Partial<SchoolBranding> | null): CSSProperties {
  const pattern: CbtBgPattern = branding?.bgPattern || 'default';
  if (pattern === 'plain') {
    return { backgroundColor: '#FFFFFF' };
  }
  if (pattern === 'grid') {
    return {
      backgroundColor: '#F8FAFC',
      backgroundImage:
        'linear-gradient(to right, rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
      backgroundSize: '28px 28px',
    };
  }
  if (pattern === 'dots') {
    return {
      backgroundColor: '#F8FAFC',
      backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.36) 1.25px, transparent 1.25px)',
      backgroundSize: '22px 22px',
    };
  }
  if (pattern === 'gradient') {
    const [pr, pg, pb] = hexToRgbTuple(branding?.primaryColor || '#0F294D', [15, 41, 77]);
    const [ar, ag, ab] = hexToRgbTuple(branding?.accentColor || '#1D4ED8', [29, 78, 216]);
    return {
      backgroundColor: '#F8FAFC',
      backgroundImage: `linear-gradient(135deg, rgba(${pr}, ${pg}, ${pb}, 0.09) 0%, #F8FAFC 48%, rgba(${ar}, ${ag}, ${ab}, 0.11) 100%)`,
    };
  }
  return { backgroundColor: '#F8FAFC' };
}

export const BRAND_COLOR_PRESETS: Array<{
  label: string;
  primaryColor: string;
  accentColor: string;
}> = [
  { label: 'Biru Akademik', primaryColor: '#0F294D', accentColor: '#1D4ED8' },
  { label: 'Hijau Nusantara', primaryColor: '#064E3B', accentColor: '#059669' },
  { label: 'Marun Elegan', primaryColor: '#4C0519', accentColor: '#BE123C' },
  { label: 'Indigo Modern', primaryColor: '#1E1B4B', accentColor: '#4F46E5' },
  { label: 'Slate Profesional', primaryColor: '#0F172A', accentColor: '#0284C7' },
];

export function hexToRgbTuple(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export async function compressImageFileToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.85,
  preferPng = false
): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
      reject(new Error('Format gambar harus PNG, JPG/JPEG, WEBP, atau GIF.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('Ukuran file gambar maksimal 8 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const ratio = Math.min(1, maxWidth / Math.max(1, w), maxHeight / Math.max(1, h));
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const outputMime = preferPng && file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl =
          outputMime === 'image/png'
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
