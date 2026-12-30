// Forecast from open-meteo.com (free, no key). Until it answers, a sample is shown and marked as such.
import { store, emit } from './lib.js';

export const CITIES = {
  'Київ': [50.45, 30.52], 'Львів': [49.84, 24.03], 'Одеса': [46.48, 30.73], 'Харків': [49.99, 36.23], 'Дніпро': [48.46, 35.05],
  'Полтава': [49.59, 34.55], 'Запоріжжя': [47.84, 35.14], 'Вінниця': [49.23, 28.47], 'Івано-Франківськ': [48.92, 24.71], 'Чернівці': [48.29, 25.94], 'Ужгород': [48.62, 22.29], 'Суми': [50.91, 34.8],
};
const kind = (c) => c <= 1 ? 'sun' : c === 2 ? 'cloud-sun' : c === 3 ? 'cloud' : c < 50 ? 'cloud-fog' : c < 70 ? 'cloud-rain' : c < 80 ? 'cloud-snow' : c < 85 ? 'cloud-rain' : c < 90 ? 'cloud-snow' : 'cloud-lightning';
const WORD = { sun: 'ясно', 'cloud-sun': 'мінлива хмарність', cloud: 'хмарно', 'cloud-fog': 'туман', 'cloud-rain': 'дощ', 'cloud-snow': 'сніг', 'cloud-lightning': 'гроза' };
const day = (i) => { const d = new Date(); d.setDate(d.getDate() + i); return d.toLocaleDateString('uk', { weekday: 'short' }); };
/** One line of advice for the day. */
const tip = (c, d, wet) => (Math.max(0, ...wet) >= 55 ? 'Скоро опади, візьми парасольку' : c.wind_speed_10m >= 35 ? 'Сильний вітер, вдягни щось щільне' : c.apparent_temperature <= -10 ? 'Мороз, бери шапку й рукавиці' : c.apparent_temperature >= 30 ? 'Спека, пий більше води' : d.uv_index_max[0] >= 6 ? 'Сонце сильне, бережи шкіру' : 'Гарний час, щоб вийти надвір');
const sample = () => ({ sample: true, t: -6, wind: 7, hum: 84, icon: 'cloud', days: [['cloud', -6], ['cloud-snow', -4], ['cloud-snow', -2], ['cloud', 0], ['sun', 1]].map(([i, t], n) => ({ d: day(n), i, t })) });

export const weather = {
  city: store.get('city', 'Київ'),
  now: sample(),
  text() { const w = this.now; return `${this.city}: ${w.t}°, ${WORD[w.icon]}, вітер ${w.wind} км/год`; },
  setCity(c) { this.city = c; store.set('city', c); this.load(); },
  async load() {
    const [la, lo] = CITIES[this.city] || CITIES['Київ'];
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&timezone=auto&forecast_days=5&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,relative_humidity_2m,pressure_msl&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,sunrise,sunset,uv_index_max,precipitation_sum`);
      if (!r.ok) throw new Error();
      const j = await r.json(), c = j.current, dd = j.daily, from = Math.max(0, j.hourly.time.findIndex((t) => t > c.time) - 1);
      const hours = [0, 2, 4, 6, 8, 10, 12].map((k) => from + k).filter((k) => k < j.hourly.time.length);
      this.now = { t: Math.round(c.temperature_2m), wind: Math.round(c.wind_speed_10m), hum: c.relative_humidity_2m, icon: kind(c.weather_code), city: this.city,
        feels: Math.round(c.apparent_temperature), dir: Math.round(c.wind_direction_10m), press: Math.round(c.pressure_msl * 0.75006), rise: dd.sunrise[0].slice(11), set: dd.sunset[0].slice(11), uv: Math.round(dd.uv_index_max[0]), rain: +dd.precipitation_sum[0].toFixed(1),
        tip: tip(c, dd, j.hourly.precipitation_probability.slice(from, from + 8)), hours: hours.map((k, n) => ({ h: n ? j.hourly.time[k].slice(11) : 'Зараз', i: kind(j.hourly.weather_code[k]), t: Math.round(j.hourly.temperature_2m[k]) })),
        days: j.daily.time.map((_, i) => ({ d: day(i), i: kind(j.daily.weather_code[i]), t: Math.round(j.daily.temperature_2m_max[i]) })) };
    } catch { if (!this.now || this.now.sample) this.now = sample(); }
    emit('weather');
  },
};
weather.load();
setInterval(() => weather.load(), 30 * 60e3);
