export interface SpeedOption {
  value: string;
  name: string;
  default: boolean;
  visible: boolean;
}

export interface PackageItem {
  title: string;
  time: string;
  size: string;
  speed: string;
  price: string;
}

export interface NitroAppItem {
  id: string;
  name: string;
  description: string;
  apkFile: string;
  icon: 'signal' | 'tv' | 'shield';
}

export interface HotspotConfig {
  siteName: string;
  networkBannerTitle: string;
  welcomeMessage: string;
  welcomeMessageV: boolean;
  textSlider1: string;
  speedOptions: SpeedOption[];
  imageCount: string;
  imageV: boolean;
  packages: PackageItem[];
  offers: string;
  salesPoints: string[];
  note: string[];
  estr: string;
  moba: string;
  whatsappNumber: string;
  phoneNumber: string;
  smsErrorNumber: string;
  loginEndpoint: string;
  qrScannerUrl: string;
  tryCount: number;
  blockTimeMinutes: number;
  showPasswordField: boolean;
  developerName: string;
  developerArabicName: string;
  logoDataUrl: string | null;
  apps: NitroAppItem[];
}

export interface SavedCard {
  username: string;
  password: string;
  savedAtMillis?: number;
  status?: 'ACTIVE' | 'ENDED' | 'EXHAUSTED';
}

export interface SimulatedSession {
  loggedIn: boolean;
  username: string;
  ip: string;
  speedValue: string;
  blockGoogleUpdates: boolean;
  bytesIn: number;
  bytesOut: number;
  priorBytesIn?: number;
  priorBytesOut?: number;
  initialTotalBytes?: number;
  remainBytesTotal: number;
  sessionTimeLeft: string;
  uptime: string;
  validity?: string;
  hasDataQuota?: boolean;
  remainBytesKnown?: boolean;
  timeLeftKnown?: boolean;
}

export type HotspotScreen =
  | 'login'
  | 'status'
  | 'price'
  | 'sell-point'
  | 'info'
  | 'QRCode'
  | 'block';

export type WorkspaceTab = 'portal' | 'editor' | 'export';

export interface GeneratedFile {
  path: string;
  language: 'html' | 'javascript' | 'css';
  description: string;
  content: string;
}
