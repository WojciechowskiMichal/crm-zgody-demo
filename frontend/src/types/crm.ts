export type Role = 'PMO' | 'ASYSTENT' | 'TEREN' | 'PROJEKTANT' | 'IT';

export type RoleLabels = Record<Role, string>;

export const DEFAULT_ROLE_LABELS: RoleLabels = {
  PMO: 'Specjalista ds. PMO',
  ASYSTENT: 'Asystent',
  TEREN: 'Pracownik Terenowy',
  PROJEKTANT: 'Projektant',
  IT: 'Admin IT',
};

export type PlotStatus =
  | 'W biurze'
  | 'W terenie'
  | 'Zgoda'
  | 'Zgoda Ustna'
  | 'Zgoda warunkowa'
  | 'Ośw. C'
  | 'Poczta'
  | 'Odmowa'
  | 'Po stronie Projektanta';

export type PlotPriority = 'LOW' | 'NORMAL' | 'HIGH';

export interface Owner {
  id: string;
  plotId?: string;
  name: string;
  phone: string;
  address?: string;
  share: string;
  status: PlotStatus;
}

export type MailStatus = 'WYSLANO' | 'AWIZOWANO' | 'ODEBRANO' | 'ZWROT';

export interface MailRecord {
  id: string;
  plotId?: string;
  status: MailStatus;
  sentDate1: string; // ISO string
  sentDate2?: string | null; // ISO string
  createdAt?: string;
}

export type HistoryType = 'WIZYTA' | 'PMO' | 'ASYSTENT' | 'PROJEKTANT';

export interface HistoryEntry {
  id: string;
  plotId?: string;
  authorId?: string | null;
  authorName: string;
  authorRole: Role;
  type: HistoryType;
  content: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  plotId?: string;
  name: string;
  mimeType: string;
  filePath?: string;
  sizeBytes: number;
  uploadedById?: string | null;
  createdAt: string;
}

export interface DesignerOption {
  id: string;
  name: string;
  email: string;
}

export interface DesignerTask {
  id: string;
  plotId?: string;
  question: string;
  assignedToId?: string | null;
  assignedToName?: string | null;
  resolution?: string | null;
  status: 'OPEN' | 'RESOLVED';
  createdById?: string | null;
  createdByName: string;
  resolvedById?: string | null;
  resolvedByName?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface Plot {
  id: string;
  projectId: string;
  number: string;
  teryt: string;
  locality?: string;
  address?: string;
  assignedDesignerId?: string | null;
  assignedDesignerName?: string | null;
  importance: 'P1' | 'P3';
  priority: PlotPriority;
  status: PlotStatus;
  isBlocked: boolean;
  manualTripsAdjustment: number;
  tripsCount?: number;
  statusChangedAt: string;
  createdAt: string;
  updatedAt: string;
  owners: Owner[];
  notes: HistoryEntry[];
  shipments: MailRecord[];
  designerTasks: DesignerTask[];
  attachments: Attachment[];
}

export interface TrashedPlot {
  id: string;
  projectId: string;
  number: string;
  teryt: string;
  importance: 'P1' | 'P3';
  status: PlotStatus;
  deletedAt: string;
  deletedByName?: string | null;
  daysLeft: number;
  project: { id: string; name: string; precinct: string };
  owners: Owner[];
  _count: { attachments: number; notes: number };
}

export interface Project {
  id: string;
  name: string;
  precinct: string;
  investor: string;
  createdAt?: string;
  updatedAt?: string;
  _count?: { plots: number };
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'PENDING' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED';
  isProtected?: boolean;
  isForeignDomain?: boolean;
  twoFactorEnabled?: boolean;
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export type LoginResponse =
  | {
      requiresTwoFactor: true;
      tempToken: string;
    }
  | {
      requiresTwoFactorSetup: true;
      tempToken: string;
      qrCodeDataUrl: string;
      secret: string;
    }
  | {
      requiresTwoFactor?: false;
      requiresTwoFactorSetup?: false;
      accessToken: string;
      refreshToken: string;
      user: UserAccount;
    };

export interface EmailNotificationResult {
  sent: boolean;
  reason?: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  details: string;
  createdAt: string;
}

export type KpiFilter =
  | 'Wszystkie'
  | 'Zgody (Wszystkie)'
  | 'W biurze'
  | 'W terenie'
  | 'Poczta'
  | 'Odmowa'
  | 'Zadania projektanta'
  | 'Alerty SLA';

export interface PublicBranding {
  appName: string;
  appDescription: string;
  companyName: string;
  logoUrl: string;
  allowedDomain: string;
  roleLabels: RoleLabels;
}

export interface AppSettings {
  id?: string;
  appName: string;
  appDescription: string;
  companyName: string;
  logoUrl: string;
  allowedDomain: string;
  roleLabels: RoleLabels;
  slaMailDays: number;
  slaDesignerDays: number;
  slaFieldDays: number;
  defaultInvestor: string;
  defaultWeatherCity: string;
  csvSeparator: ';' | ',';
  tableDensity: 'compact' | 'comfortable';
  showColumnTeryt: boolean;
  showColumnImportance: boolean;
  showColumnTrips: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  appName: 'CRM - Zgody',
  appDescription: 'Zarządzanie działkami i zgodami właścicieli w terenie.',
  companyName: 'Przykładowa Firma Sp. z o.o.',
  logoUrl: '',
  allowedDomain: '',
  roleLabels: { ...DEFAULT_ROLE_LABELS },
  slaMailDays: 14,
  slaDesignerDays: 7,
  slaFieldDays: 7,
  defaultInvestor: 'OPL',
  defaultWeatherCity: 'Lwówek Śląski',
  csvSeparator: ';',
  tableDensity: 'compact',
  showColumnTeryt: true,
  showColumnImportance: true,
  showColumnTrips: true,
};

export type StatementTemplateId =
  | 'zgoda_zwykla'
  | 'zgoda_warunkowa'
  | 'oswiadczenie_c'
  | 'pismo_poczta';

export interface DailyForecast {
  date: string; // YYYY-MM-DD
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitation: number;
}

export interface CurrentWeather {
  temperature: number;
  weatherCode: number;
  windSpeed: number;
  locationName: string;
  country?: string;
  latitude: number;
  longitude: number;
}

export interface Trip {
  id: string;
  projectId: string;
  locality: string;
  dateFrom: string; // ISO string or YYYY-MM-DD
  dateTo: string; // ISO string or YYYY-MM-DD
  plotIds: string[];
  createdById?: string | null;
  createdAt?: string;
}
