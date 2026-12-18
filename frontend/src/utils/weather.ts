import { CurrentWeather, DailyForecast } from '../types/crm';

export interface GeoLocationResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  admin1?: string;
}

export type WeatherIconKey =
  | 'sun'
  | 'cloud-sun'
  | 'cloud'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'storm';

export function mapWmoCode(code: number): {
  label: string;
  iconKey: WeatherIconKey;
} {
  if (code === 0) return { label: 'Bezchmurnie', iconKey: 'sun' };
  if (code === 1 || code === 2)
    return { label: 'Częściowe zachmurzenie', iconKey: 'cloud-sun' };
  if (code === 3) return { label: 'Pochmurno', iconKey: 'cloud' };
  if (code === 45 || code === 48) return { label: 'Mgła', iconKey: 'fog' };
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return { label: 'Opady deszczu', iconKey: 'rain' };
  }
  if ([71, 73, 75, 77, 85, 86].includes(code)) {
    return { label: 'Opady śniegu', iconKey: 'snow' };
  }
  if ([95, 96, 99].includes(code)) {
    return { label: 'Burza', iconKey: 'storm' };
  }
  return { label: 'Zmienna pogoda', iconKey: 'cloud-sun' };
}

export async function searchLocation(
  query: string
): Promise<GeoLocationResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    trimmed
  )}&count=5&language=pl&format=json`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Nie udało się połączyć z usługą lokalizacji Open-Meteo.');
  }
  const data = await response.json();
  return Array.isArray(data.results) ? data.results : [];
}

export async function fetchWeather(
  latitude: number,
  longitude: number,
  locationName: string,
  country?: string
): Promise<{ current: CurrentWeather; daily: DailyForecast[] }> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
    String(latitude)
  )}&longitude=${encodeURIComponent(
    String(longitude)
  )}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Europe%2FWarsaw&forecast_days=16`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Nie udało się pobrać prognozy pogody z Open-Meteo.');
  }
  const data = await response.json();

  const current: CurrentWeather = {
    temperature: Math.round(data.current?.temperature_2m ?? 0),
    weatherCode: data.current?.weather_code ?? 0,
    windSpeed: Math.round(data.current?.wind_speed_10m ?? 0),
    locationName,
    country,
    latitude,
    longitude,
  };

  const times: string[] = data.daily?.time || [];
  const codes: number[] = data.daily?.weather_code || [];
  const maxTemps: number[] = data.daily?.temperature_2m_max || [];
  const minTemps: number[] = data.daily?.temperature_2m_min || [];
  const precips: number[] = data.daily?.precipitation_sum || [];

  const daily: DailyForecast[] = times.map((date, idx) => ({
    date,
    weatherCode: codes[idx] ?? 0,
    tempMax: Math.round(maxTemps[idx] ?? 0),
    tempMin: Math.round(minTemps[idx] ?? 0),
    precipitation: Number((precips[idx] ?? 0).toFixed(1)),
  }));

  return { current, daily };
}
