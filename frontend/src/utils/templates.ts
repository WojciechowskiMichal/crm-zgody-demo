export type MessageChannel = 'SMS' | 'EMAIL';

export interface MessageTemplate {
  id: string;
  channel: MessageChannel;
  title: string;
  subject?: string;
  body: string;
}

export interface TemplateVariables {
  wlasciciel: string;
  dzialka: string;
  obreb: string;
  inwestor: string;
  firma: string;
  telefon: string;
}

const STORAGE_KEY = 'crm_zgody_message_templates';

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: 'sms-missed-visit',
    channel: 'SMS',
    title: 'Prośba o kontakt (nie zastano w terenie)',
    body: 'Dzień dobry {{wlasciciel}}, byłem dziś w sprawie inwestycji {{inwestor}} dotyczącej działki nr {{dzialka}} (obręb {{obreb}}), ale nie zastałem Państwa na miejscu. Proszę o kontakt pod numerem {{telefon}}. Pozdrawiam, {{firma}}.',
  },
  {
    id: 'sms-visit-confirm',
    channel: 'SMS',
    title: 'Potwierdzenie terminu wizyty w terenie',
    body: 'Dzień dobry {{wlasciciel}}, potwierdzam wizytę przedstawiciela {{firma}} w sprawie zgody dla działki nr {{dzialka}} (obręb {{obreb}}, inwestor: {{inwestor}}). W razie zmiany terminu proszę o telefon: {{telefon}}.',
  },
  {
    id: 'sms-mail-reminder',
    channel: 'SMS',
    title: 'Przypomnienie o wysłanym liście / zgodzie',
    body: 'Dzień dobry {{wlasciciel}}, przypominamy o przesłanych dokumentach zgody dla działki nr {{dzialka}} (obręb {{obreb}}). Chętnie odpowiemy na pytania lub odbierzemy podpisany dokument osobiście. Kontakt: {{telefon}} ({{firma}}).',
  },
  {
    id: 'email-consent-invite',
    channel: 'EMAIL',
    title: 'Zaproszenie do podpisania zgody + opis inwestycji',
    subject: 'Zgoda na wejście w teren — działka nr {{dzialka}}, obręb {{obreb}} ({{inwestor}})',
    body: `Szanowna Pani / Szanowny Panie {{wlasciciel}},\n\nw imieniu firmy {{firma}}, realizującej zadanie dla inwestora {{inwestor}}, zwracamy się z uprzejmą prośbą o uzgodnienie i podpisanie zgody na dysponowanie nieruchomością dla działki nr {{dzialka}} w obrębie {{obreb}}.\n\nPlanowane prace prowadzone będą z zachowaniem należytej staranności, a teren po zakończeniu robót zostanie przywrócony do stanu pierwotnego.\n\nW razie jakichkolwiek pytań lub chęci umówienia spotkania prosimy o kontakt telefoniczny pod numerem {{telefon}} lub odpowiedź na tę wiadomość.\n\nZ poważaniem,\nZespół {{firma}}`,
  },
  {
    id: 'email-map-review',
    channel: 'EMAIL',
    title: 'Przesłanie projektu/mapki do akceptacji właściciela',
    subject: 'Projekt przebiegu trasy — działka nr {{dzialka}}, obręb {{obreb}}',
    body: `Dzień dobry {{wlasciciel}},\n\nw załączniku przesyłamy mapkę z proponowanym przebiegiem infrastruktury dla inwestycji {{inwestor}} na działce nr {{dzialka}} (obręb {{obreb}}).\n\nProsimy o zapoznanie się z propozycją i potwierdzenie akceptacji lub przekazanie ewentualnych uwag. Jesteśmy do dyspozycji pod numerem telefonu {{telefon}}.\n\nPozdrawiamy,\n{{firma}}`,
  },
];

export function loadMessageTemplates(): MessageTemplate[] {
  if (typeof localStorage === 'undefined') return DEFAULT_MESSAGE_TEMPLATES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MESSAGE_TEMPLATES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_MESSAGE_TEMPLATES;
    }
    return parsed;
  } catch {
    return DEFAULT_MESSAGE_TEMPLATES;
  }
}

export function saveMessageTemplates(templates: MessageTemplate[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // ignore storage quota errors
  }
}

export function resetMessageTemplates(): MessageTemplate[] {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return DEFAULT_MESSAGE_TEMPLATES;
}

export function renderMessageTemplate(
  text: string,
  vars: TemplateVariables
): string {
  return text
    .replace(/\{\{\s*wlasciciel\s*\}\}/gi, vars.wlasciciel || 'Właściciel')
    .replace(/\{\{\s*dzialka\s*\}\}/gi, vars.dzialka || '—')
    .replace(/\{\{\s*obreb\s*\}\}/gi, vars.obreb || '—')
    .replace(/\{\{\s*inwestor\s*\}\}/gi, vars.inwestor || '—')
    .replace(/\{\{\s*firma\s*\}\}/gi, vars.firma || 'Przykładowa Firma')
    .replace(/\{\{\s*telefon\s*\}\}/gi, vars.telefon || '—');
}
