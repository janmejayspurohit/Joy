export type Precipitation = 'none' | 'rain' | 'snow' | 'sleet';

export type Weather = {
  summary: string;
  cloud: number;
  precipitation: Precipitation;
  intensity: number;
  thunder: boolean;
  fog: number;
  windKph: number;
  windFromDeg: number;
  temperatureC: number | null;
  observedAt: number;
};

export type Conditions = {
  latitude: number;
  longitude: number;
  source: 'device' | 'city' | 'timezone';
  weather?: Weather;
};
