import {
  AppSettings,
  Attachment,
  AuditLogEntry,
  DesignerOption,
  DesignerTask,
  EmailNotificationResult,
  HistoryEntry,
  HistoryType,
  LoginResponse,
  MailRecord,
  MailStatus,
  Owner,
  Plot,
  PlotPriority,
  PlotStatus,
  Project,
  PublicBranding,
  Role,
  TrashedPlot,
  Trip,
  UserAccount,
} from '../types/crm';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (!path) return '';
  if (
    /^https?:\/\//i.test(path) ||
    path.startsWith('data:') ||
    path.startsWith('blob:')
  ) {
    return path;
  }
  if (API_BASE && (path.startsWith('/api/') || path.startsWith('/uploads/'))) {
    return `${API_BASE}${path}`;
  }
  return path;
}

let memoryAccessToken: string | null = null;

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function setTokens(accessToken: string | null, _refreshToken?: string | null) {
  memoryAccessToken = accessToken;
}

export function clearTokens() {
  setTokens(null);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem('crm_zgody_offline_queue');
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('crm_zgody_offline_plots_')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function restoreSession(): Promise<string | null> {
  return refreshAccessToken();
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: '{}',
      });

      if (!res.ok) {
        clearTokens();
        return null;
      }

      const data = await res.json();
      if (data?.accessToken) {
        setTokens(data.accessToken);
        return data.accessToken as string;
      }
      clearTokens();
      return null;
    } catch {
      clearTokens();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
  retryOn401?: boolean;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const { skipAuth = false, retryOn401 = true, headers, body, ...rest } = options;

  const finalHeaders = new Headers(headers);
  if (!skipAuth && memoryAccessToken) {
    finalHeaders.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  if (body && !(body instanceof FormData) && !finalHeaders.has('Content-Type')) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(path), {
    ...rest,
    headers: finalHeaders,
    body,
    credentials: 'include',
  });

  if (res.status === 401 && !skipAuth && retryOn401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, { ...options, retryOn401: false });
    }
  }

  if (!res.ok) {
    let msg = `Błąd serwera (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
      else if (errData?.message) msg = errData.message;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(res.status, msg);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownloadBlob(path: string, retryOn401 = true): Promise<Blob> {
  const headers = new Headers();
  if (memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  const res = await fetch(resolveApiUrl(path), {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiDownloadBlob(path, false);
    }
  }

  if (!res.ok) {
    let msg = `Nie udało się pobrać pliku (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, msg);
  }

  return await res.blob();
}

export const api = {
  auth: {
    login: (email: string, password: string) =>
      apiRequest<LoginResponse>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email, password }),
      }),
    login2fa: (tempToken: string, code: string) =>
      apiRequest<{ accessToken: string; refreshToken: string; user: UserAccount }>(
        '/api/auth/login/2fa',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({ tempToken, code }),
        }
      ),
    login2faSetup: (tempToken: string, code: string) =>
      apiRequest<{ setupComplete: boolean; message: string }>(
        '/api/auth/login/2fa-setup',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({ tempToken, code }),
        }
      ),
    setup2fa: () =>
      apiRequest<{ secret: string; otpauthUrl: string; qrCodeDataUrl: string }>(
        '/api/auth/2fa/setup',
        { method: 'POST' }
      ),
    enable2fa: (code: string) =>
      apiRequest<{ message: string; twoFactorEnabled: boolean }>(
        '/api/auth/2fa/enable',
        {
          method: 'POST',
          body: JSON.stringify({ code }),
        }
      ),
    disable2fa: (password: string, code?: string) =>
      apiRequest<{ message: string; twoFactorEnabled: boolean }>(
        '/api/auth/2fa/disable',
        {
          method: 'POST',
          body: JSON.stringify(code ? { password, code } : { password }),
        }
      ),
    register: (payload: {
      name: string;
      email: string;
      password: string;
      role: 'PMO' | 'ASYSTENT' | 'TEREN' | 'PROJEKTANT';
    }) =>
      apiRequest<{ message: string; user: UserAccount }>('/api/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(payload),
      }),
    me: () => apiRequest<{ user: UserAccount }>('/api/auth/me'),
    logout: () =>
      apiRequest<{ message: string }>('/api/auth/logout', {
        method: 'POST',
        skipAuth: true,
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        body: '{}',
      }),
    changePassword: (currentPassword: string, newPassword: string) =>
      apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },

  users: {
    list: () => apiRequest<{ users: UserAccount[] }>('/api/users'),
    approve: (id: string, role?: Role) =>
      apiRequest<{
        user: UserAccount;
        emailNotification?: EmailNotificationResult;
      }>(`/api/users/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify(role ? { role } : {}),
      }),
    reject: (id: string) =>
      apiRequest<{ user: UserAccount }>(`/api/users/${id}/reject`, {
        method: 'PATCH',
      }),
    changeRole: (id: string, role: Role) =>
      apiRequest<{ user: UserAccount }>(`/api/users/${id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    resetPassword: (
      id: string,
      data: { newPassword?: string; mustChangePassword?: boolean }
    ) =>
      apiRequest<{
        message: string;
        temporaryPassword?: string;
        mustChangePassword: boolean;
      }>(`/api/users/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    clearPassword: (id: string) =>
      apiRequest<{ message: string }>(`/api/users/${id}/clear-password`, {
        method: 'POST',
      }),
    suspend: (id: string) =>
      apiRequest<{ user: UserAccount }>(`/api/users/${id}/suspend`, {
        method: 'POST',
      }),
    activate: (id: string) =>
      apiRequest<{ user: UserAccount }>(`/api/users/${id}/activate`, {
        method: 'POST',
      }),
    reset2fa: (id: string) =>
      apiRequest<{ message: string }>(`/api/users/${id}/reset-2fa`, {
        method: 'POST',
      }),
    remove: (id: string) =>
      apiRequest<{ message: string }>(`/api/users/${id}`, {
        method: 'DELETE',
      }),
  },

  projects: {
    list: () => apiRequest<{ projects: Project[] }>('/api/projects'),
    create: (data: { name: string; precinct: string; investor: string }) =>
      apiRequest<{ project: Project }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (
      id: string,
      data: Partial<{ name: string; precinct: string; investor: string }>
    ) =>
      apiRequest<{ project: Project }>(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      apiRequest<{ message: string }>(`/api/projects/${id}`, {
        method: 'DELETE',
      }),
    exportCsvBlob: (id: string) => apiDownloadBlob(`/api/projects/${id}/export-csv`),
  },

  plots: {
    list: (projectId?: string) =>
      apiRequest<{ plots: Plot[] }>(
        projectId
          ? `/api/plots?projectId=${encodeURIComponent(projectId)}`
          : '/api/plots'
      ),
    listDesigners: () =>
      apiRequest<{ designers: DesignerOption[] }>('/api/plots/designers'),
    create: (data: {
      projectId: string;
      number: string;
      teryt?: string;
      locality?: string;
      address?: string;
      assignedDesignerId?: string | null;
      importance?: 'P1' | 'P3';
      priority?: PlotPriority;
      status?: PlotStatus;
      isBlocked?: boolean;
      owners?: Array<{
        name: string;
        phone?: string;
        share?: string;
        status?: PlotStatus;
      }>;
    }) =>
      apiRequest<{ plot: Plot }>('/api/plots', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (
      id: string,
      data: Partial<{
        number: string;
        teryt: string;
        locality: string;
        address: string;
        assignedDesignerId: string | null;
        importance: 'P1' | 'P3';
        priority: PlotPriority;
        status: PlotStatus;
        isBlocked: boolean;
        manualTripsAdjustment: number;
      }>
    ) =>
      apiRequest<{ plot: Plot }>(`/api/plots/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      apiRequest<{ message: string }>(`/api/plots/${id}`, {
        method: 'DELETE',
      }),
    delete: (id: string) =>
      apiRequest<{ message: string }>(`/api/plots/${id}`, {
        method: 'DELETE',
      }),
    bulk: (data: {
      projectId: string;
      plotIds: string[];
      status?: PlotStatus;
      isBlocked?: boolean;
      assignedDesignerId?: string | null;
    }) =>
      apiRequest<{ updatedCount: number }>('/api/plots/bulk', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    bulkDelete: (data: { projectId: string; plotIds: string[] }) =>
      apiRequest<{ deletedCount: number }>('/api/plots/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    trash: (projectId?: string) =>
      apiRequest<{ plots: TrashedPlot[] }>(
        projectId
          ? `/api/plots/trash?projectId=${encodeURIComponent(projectId)}`
          : '/api/plots/trash'
      ),
    restore: (id: string) =>
      apiRequest<{ plot: Plot }>(`/api/plots/${id}/restore`, {
        method: 'POST',
        body: '{}',
      }),
    permanentDelete: (id: string) =>
      apiRequest<{ message: string }>(`/api/plots/${id}/permanent`, {
        method: 'DELETE',
      }),
    addOwner: (
      plotId: string,
      data: {
        name: string;
        phone?: string;
        address?: string;
        share?: string;
        status?: PlotStatus;
      }
    ) =>
      apiRequest<{ owner: Owner }>(`/api/plots/${plotId}/owners`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateOwner: (
      plotId: string,
      ownerId: string,
      data: Partial<{
        name: string;
        phone: string;
        address: string;
        share: string;
        status: PlotStatus;
      }>
    ) =>
      apiRequest<{ owner: Owner }>(`/api/plots/${plotId}/owners/${ownerId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    removeOwner: (plotId: string, ownerId: string) =>
      apiRequest<{ message: string }>(`/api/plots/${plotId}/owners/${ownerId}`, {
        method: 'DELETE',
      }),
    addNote: (plotId: string, content: string, type?: HistoryType) =>
      apiRequest<{ note: HistoryEntry }>(`/api/plots/${plotId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content, type }),
      }),
    updateNote: (plotId: string, noteId: string, content: string) =>
      apiRequest<{ note: HistoryEntry }>(`/api/plots/${plotId}/notes/${noteId}`, {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
    removeNote: (plotId: string, noteId: string) =>
      apiRequest<{ message: string }>(`/api/plots/${plotId}/notes/${noteId}`, {
        method: 'DELETE',
      }),
    addShipment: (
      plotId: string,
      data: { status?: MailStatus; sentDate1?: string; sentDate2?: string | null }
    ) =>
      apiRequest<{ shipment: MailRecord }>(`/api/plots/${plotId}/shipments`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateShipment: (
      plotId: string,
      shipmentId: string,
      data: Partial<{
        status: MailStatus;
        sentDate1: string;
        sentDate2: string | null;
      }>
    ) =>
      apiRequest<{ shipment: MailRecord }>(
        `/api/plots/${plotId}/shipments/${shipmentId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(data),
        }
      ),
    removeShipment: (plotId: string, shipmentId: string) =>
      apiRequest<{ message: string }>(
        `/api/plots/${plotId}/shipments/${shipmentId}`,
        {
          method: 'DELETE',
        }
      ),
    addDesignerTask: (
      plotId: string,
      question: string,
      assignedToId?: string | null
    ) =>
      apiRequest<{ task: DesignerTask }>(`/api/plots/${plotId}/designer-tasks`, {
        method: 'POST',
        body: JSON.stringify(
          assignedToId ? { question, assignedToId } : { question }
        ),
      }),
    resolveDesignerTask: (plotId: string, taskId: string, resolution: string) =>
      apiRequest<{ task: DesignerTask }>(
        `/api/plots/${plotId}/designer-tasks/${taskId}/resolve`,
        {
          method: 'PATCH',
          body: JSON.stringify({ resolution }),
        }
      ),
    removeDesignerTask: (plotId: string, taskId: string) =>
      apiRequest<{ message: string }>(
        `/api/plots/${plotId}/designer-tasks/${taskId}`,
        {
          method: 'DELETE',
        }
      ),
    uploadAttachment: (plotId: string, file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiRequest<{ attachment: Attachment }>(
        `/api/plots/${plotId}/attachments`,
        {
          method: 'POST',
          body: formData,
        }
      );
    },
    downloadAttachmentBlob: (attachmentId: string) =>
      apiDownloadBlob(`/api/plots/attachments/${attachmentId}/download`),
    removeAttachment: (plotId: string, attachmentId: string) =>
      apiRequest<{ message: string }>(
        `/api/plots/${plotId}/attachments/${attachmentId}`,
        {
          method: 'DELETE',
        }
      ),
  },

  trips: {
    list: (projectId?: string) =>
      apiRequest<{ trips: Trip[] }>(
        projectId
          ? `/api/trips?projectId=${encodeURIComponent(projectId)}`
          : '/api/trips'
      ),
    create: (data: {
      projectId: string;
      locality: string;
      dateFrom: string;
      dateTo: string;
      plotIds: string[];
    }) =>
      apiRequest<{ trip: Trip }>('/api/trips', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      apiRequest<{ message: string }>(`/api/trips/${id}`, {
        method: 'DELETE',
      }),
  },

  settings: {
    getPublic: () =>
      apiRequest<PublicBranding>('/api/settings/public', { skipAuth: true }),
    get: () => apiRequest<{ settings: AppSettings }>('/api/settings'),
    update: (data: Partial<AppSettings>) =>
      apiRequest<{ settings: AppSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    uploadLogo: (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiRequest<{ logoUrl: string; settings: AppSettings }>(
        '/api/settings/logo',
        {
          method: 'POST',
          body: formData,
        }
      );
    },
  },

  auditLogs: {
    list: (limit = 200) =>
      apiRequest<{ logs: AuditLogEntry[] }>(`/api/audit-logs?limit=${limit}`),
    exportCsvBlob: () => apiDownloadBlob('/api/audit-logs/export'),
  },
};
