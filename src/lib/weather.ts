import { z } from 'zod';
import { isDateOnly } from '@/domain/schedule';

const CONDITION_NAMES: Record<number, string> = {
  0: '晴',
  1: '大部晴',
  2: '多云',
  3: '阴',
  45: '雾',
  48: '雾',
  51: '毛毛雨',
  53: '毛毛雨',
  55: '毛毛雨',
  56: '冻毛毛雨',
  57: '冻毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '冻雨',
  67: '冻雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪粒',
  80: '阵雨',
  81: '阵雨',
  82: '强阵雨',
  85: '阵雪',
  86: '强阵雪',
  95: '雷雨',
  96: '雷雨伴冰雹',
  99: '雷雨伴冰雹',
};

const CityItemSchema = z.object({
  name: z.string().min(1),
  admin1: z.string().optional(),
  country: z.string().optional(),
  latitude: z.number().finite(),
  longitude: z.number().finite(),
});

const GeocodingResponseSchema = z.object({
  results: z.array(CityItemSchema).optional(),
});

const ForecastResponseSchema = z.object({
  daily: z.object({
    time: z.array(z.string()).min(1),
    weather_code: z.array(z.number().int()).min(1),
    temperature_2m_min: z.array(z.number().finite()).min(1),
    temperature_2m_max: z.array(z.number().finite()).min(1),
  }),
});

export type CityOption = z.infer<typeof CityItemSchema>;

export interface CityWeatherResult {
  summary: string;
  day: string;
}

async function fetchJson(endpoint: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(params).toString();
  const timeoutSignal = AbortSignal.timeout(9000);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(url, {
    signal: combined,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export async function searchCities(name: string, signal?: AbortSignal): Promise<CityOption[]> {
  const raw = await fetchJson(
    'https://geocoding-api.open-meteo.com/v1/search',
    { name, count: '5', language: 'zh', format: 'json' },
    signal,
  );
  const parsed = GeocodingResponseSchema.parse(raw);
  return parsed.results ?? [];
}

export async function fetchTodayWeather(city: CityOption, signal?: AbortSignal): Promise<CityWeatherResult> {
  const raw = await fetchJson(
    'https://api.open-meteo.com/v1/forecast',
    {
      latitude: String(city.latitude),
      longitude: String(city.longitude),
      timezone: 'auto',
      forecast_days: '1',
      daily: 'weather_code,temperature_2m_min,temperature_2m_max',
    },
    signal,
  );
  const parsed = ForecastResponseSchema.parse(raw);
  const code = parsed.daily.weather_code[0];
  const low = parsed.daily.temperature_2m_min[0];
  const high = parsed.daily.temperature_2m_max[0];
  const day = parsed.daily.time[0];
  const condition = code !== undefined ? CONDITION_NAMES[code] : undefined;

  if (!condition || low === undefined || high === undefined || !day || !isDateOnly(day)) {
    throw new Error('天气数据不完整');
  }

  const min = Math.round(low);
  const max = Math.round(high);
  return {
    summary: `${city.name} · ${condition} ${min === max ? min : `${min}～${max}`}°C`,
    day,
  };
}
