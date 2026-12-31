import { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  Bar,
  BarChart,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot,
} from 'recharts';
import type { DailyForecast, HourlyForecast } from '@/lib/weather-api';
import { getWeatherIcon } from '@/lib/weather-icons';
import { describeWeatherCode } from '@/lib/weather-api';
import { formatFelsius, formatFelsiusValue, FELSIUS_UNIT, formatTime, formatPrecipitation } from '@/lib/units';
import { parseLocalDateString, formatLongDate } from '@/lib/date-utils';
import { useSettings } from '@/lib/use-settings';
import { getDominantDaytimeCode, isPrecipitationCode } from '@/lib/weather-helpers';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

type DayPoint = {
  hour: number;
  actual: number;
  feels: number;
};

type PrecipitationHour = {
  hour: number;
  precip: number | null;
  precipAmount: number | null;
};

export function DailyDetailContent({
  daily,
  hourly,
  localNow,
  initialDayIndex,
  current,
  dominantCode,
}: {
  daily: DailyForecast;
  hourly: HourlyForecast;
  localNow: string;
  initialDayIndex: number;
  current: any;
  dominantCode?: number;
}) {
  const [selectedDay, setSelectedDay] = useState(initialDayIndex);
  const [mode, setMode] = useState<'actual' | 'feels'>('actual');
  const { settings } = useSettings();
  const [chartWidth, setChartWidth] = useState(0);

  const selectedDate = parseLocalDateString(daily.time[selectedDay]);
  const dateHeading = formatLongDate(selectedDate, settings.longDateFormat);

  const dayHours = useMemo<DayPoint[]>(() => {
    const dateStr = daily.time[selectedDay];
    const pts: DayPoint[] = [];
    hourly.time.forEach((t, i) => {
      if (!t.startsWith(dateStr)) return;
      const hour = Number(t.slice(11, 13));
      pts.push({
        hour,
        actual: formatFelsiusValue(hourly.temperature_2m[i]),
        feels: formatFelsiusValue(hourly.apparent_temperature[i]),
      });
    });
    return pts.sort((a, b) => a.hour - b.hour);
  }, [daily.time, hourly, selectedDay]);

  const activeKey = mode === 'actual' ? 'actual' : 'feels';
  const highPoint = dayHours.length
    ? dayHours.reduce((b, p) => (p[activeKey] > b[activeKey] ? p : b))
    : null;
  const lowPoint = dayHours.length
    ? dayHours.reduce((b, p) => (p[activeKey] < b[activeKey] ? p : b))
    : null;

  const precipitation = useMemo(() => {
  const date = daily.time[selectedDay];
  const isToday = date === localNow.slice(0, 10);
  const currentHour = Number(localNow.slice(11, 13));
  const minute = Number(localNow.slice(14, 16));

  const amount = (n: number | null | undefined) =>
    n != null && Number.isFinite(n) && n >= 0 ? n : null;

  // Full local calendar day's precipitation.
  const dailyTotal = amount(
    daily.precipitation_sum?.[selectedDay]
  );

  const hours: PrecipitationHour[] = [];

  let remaining: number | null = isToday ? 0 : null;
  let prorated = false;

  // Keep device time zone differences out of calendar arithmetic.
  const midnight = Date.parse(`${date}T00:00:00Z`);

  const indices = new Map(
    hourly.time.map((t, i) => [t.slice(0, 13), i])
  );

  for (let hour = 0; hour < 24; hour++) {
    // Open-Meteo timestamps precipitation at the end of each hour.
    const end = new Date(
      midnight + (hour + 1) * 3_600_000
    ).toISOString().slice(0, 13);

    const i = indices.get(end);

    const mm = i === undefined
      ? null
      : amount(hourly.precipitation[i]);

    if (i !== undefined) {
      hours.push({
        hour,
        precip: hourly.precipitation_probability[i] ?? null,
        precipAmount: mm,
      });
    }

    // Skip completed hours and dates other than today.
    if (remaining === null || hour < currentHour) continue;

    if (mm === null) {
      remaining = null;
    } else if (hour === currentHour && minute > 0) {
      // Estimate the amount left in the current hour.
      remaining += mm * (60 - minute) / 60;
      prorated = mm > 0;
    } else {
      remaining += mm;
    }
  }

  return {
    hours,
    dailyTotal,
    remaining,
    isToday,
    prorated: prorated && remaining !== null,
  };
}, [daily, hourly, selectedDay, localNow]);

const formatAmount = (mm: number | null) =>
  mm === null
    ? <span aria-label="Unavailable">—</span>
    : formatPrecipitation(mm, settings.precipitationUnit);

  const actualHigh = daily.temperature_2m_max[selectedDay];
  const actualLow = daily.temperature_2m_min[selectedDay];

  const hourlyActualValues = dayHours.map((p) => p.actual);

  const hasDailyHourlyMismatch =
    mode === 'actual' &&
    hourlyActualValues.length > 0 &&
    (
      Math.abs(
        formatFelsiusValue(actualHigh) -
        Math.max(...hourlyActualValues)
      ) >= 2 ||
      Math.abs(
        formatFelsiusValue(actualLow) -
        Math.min(...hourlyActualValues)
      ) >= 2
    );

  const feelsHigh = dayHours.length ? Math.max(...dayHours.map((p) => p.feels)) : formatFelsiusValue(actualHigh);
  const feelsLow = dayHours.length ? Math.min(...dayHours.map((p) => p.feels)) : formatFelsiusValue(actualLow);

  const displayHigh = mode === 'actual' ? formatFelsius(actualHigh) : `${feelsHigh}${FELSIUS_UNIT}`;
  const displayLow = mode === 'actual' ? formatFelsius(actualLow) : `${feelsLow}${FELSIUS_UNIT}`;

  const isToday = selectedDay === 0;
  const isMidnightSun = daily.daylight_duration[0] > 86340;
  const isPolarNight = daily.daylight_duration?.[selectedDay] === 0;

  const detailsIsDay = isPolarNight
    ? 0
    : isToday
      ? (isMidnightSun ? 1 : current?.is_day ?? 1)
      : 1;
  
  let displayCode: number;
  if (selectedDay === 0 && dominantCode !== undefined) {
    displayCode = dominantCode;
  } else if (selectedDay === 0) {
    const rawCurrentCode = current?.weather_code ?? 3;
    displayCode = rawCurrentCode;
  } else {
    displayCode = getDominantDaytimeCode(hourly, daily, daily.time[selectedDay]);
  }

  const Icon = getWeatherIcon(displayCode, detailsIsDay);

  const precipChance = daily.precipitation_probability_max[selectedDay];

  const formatTooltipTime = (hour: number) =>
    formatTime(new Date(2000, 0, 1, hour), settings.timeFormat);

  const hourStep =
  chartWidth >= 1500 ? 1 :
  chartWidth >= 780 ? 2 :
  chartWidth >= 540 ? 3 :
  chartWidth >= 400 ? 4 :
  chartWidth >= 250 ? 6 : 12;

// Maintain 24 evenly positioned hourly slots.
const chartRows = Array.from({ length: 24 }, (_, hour) => ({
  ...dayHours.find(p => p.hour === hour),
  ...precipitation.hours.find(p => p.hour === hour),
  hour,
}));

// Align temperature points with precipitation bar centres.
const side = 24;
const halfSlot = Math.max(0, chartWidth - 2 * side) / 48;
const tempSide = side + halfSlot;

const timeAxis = (
  <XAxis
    dataKey="hour"
    type="category"
    interval={hourStep - 1}
    tickFormatter={formatTooltipTime}
    tickLine={false}
    axisLine={false}
    tick={{
      fontSize: 11,
      fill: 'hsl(var(--muted-foreground))',
    }}
  />
);

  const CustomPrecipTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload as PrecipitationHour;
      return (
        <div style={{
          background: 'hsl(var(--background))',
          border: '1px solid hsl(var(--border))',
          borderRadius: '0.75rem',
          padding: '12px 14px',
        }} className="shadow-sm flex flex-col gap-1">
          <p className="text-foreground text-[15px] mb-1">
            {formatTooltipTime(data.hour)}–{formatTooltipTime(data.hour + 1)}
          </p>

          <p
            style={{ color: 'hsl(var(--primary))' }}
            className="font-medium text-sm"
          >
            Chance {data.precip == null ? '—' : `${data.precip}%`}
          </p>

          <p
            style={{ color: 'hsl(210, 100%, 50%)' }}
            className="font-medium text-sm"
          >
            Amount {formatAmount(data.precipAmount)}
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-7 gap-1">
        {daily.time.map((dateStr, i) => {
          const date = parseLocalDateString(dateStr);
          const isSelected = i === selectedDay;
          const isTodayTab = i === 0;
          return (
            <button
              key={dateStr}
              onClick={() => setSelectedDay(i)}
              className="flex flex-col items-center gap-1.5 py-1 rounded-xl transition-colors"
            >
              <span className={`text-[11px] font-bold uppercase ${isTodayTab && !isSelected ? 'text-primary' : 'text-foreground/40'}`}>
                {WEEKDAY_LETTERS[date.getDay()]}
              </span>
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-semibold ${isSelected ? 'bg-primary text-primary-foreground' : 'text-foreground/80'}`}>
                {date.getDate()}
              </span>
            </button>
          );
        })}
      </div>
      <div className="text-center text-sm font-semibold text-foreground/70">{dateHeading}</div>

      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-medium tracking-tight">{displayHigh}</span>
            <span className="text-xl font-medium text-foreground/50">{displayLow}</span>
          </div>
          <div className="text-sm font-semibold text-foreground/60">
            {mode === 'actual'
              ? `${describeWeatherCode(displayCode)} · Felsius (${FELSIUS_UNIT})`
              : `Feels Like · Felsius (${FELSIUS_UNIT})`}
          </div>
        </div>
        <Icon className="w-10 h-10 text-primary" strokeWidth={1.5} />
      </div>

      {/* Theme-Softened Segmented Control Track */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.03] dark:border-white/[0.03]">
        <button
          type="button"
          onClick={() => setMode('actual')}
          className={`py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === 'actual'
              ? 'bg-background text-foreground shadow-xs border border-black/5 dark:border-white/5 dark:bg-white/[0.02]'
              : 'text-foreground/60 hover:text-foreground'
          }`}
        >
          Actual
        </button>
        <button
          type="button"
          onClick={() => setMode('feels')}
          className={`py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === 'feels'
              ? 'bg-background text-foreground shadow-xs border border-black/5 dark:border-white/5 dark:bg-white/[0.08]'
              : 'text-foreground/60 hover:text-foreground'
          }`}
        >
          Feels Like
        </button>
      </div>
      <p className="text-xs text-foreground/50 -mt-2">
        {mode === 'actual'
          ? 'The actual temperature.'
          : 'What the temperature feels like, accounting for wind and humidity.'}
      </p>

      <div className="glass-panel p-4 h-48">
          <ResponsiveContainer
            width="100%"
            height="100%"
            onResize={width => setChartWidth(Math.round(width))}
          >
            <AreaChart
              data={chartRows}
              margin={{
                top: 20,
                right: tempSide,
                left: tempSide,
                bottom: 0,
              }}
            >
            <defs>
              <linearGradient id="dailyActualFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.4} />
                <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="dailyFeelsFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
              </linearGradient>
            </defs>
            {timeAxis}
            <YAxis 
              hide 
              domain={[
                (dataMin: number) => Math.floor(dataMin - 3), 
                (dataMax: number) => Math.ceil(dataMax + 3)
              ]} 
            />
            <Tooltip
              formatter={(value: number, name: string): [string, string] => [
                `${value}${FELSIUS_UNIT}`,
                name === 'actual' ? 'Actual' : 'Feels Like',
              ]}
              labelFormatter={(label, payload) => {
                if (payload && payload.length > 0) {
                  const rawHour = payload[0].payload.hour;
                  return formatTooltipTime(rawHour);
                }
                return label;
              }}
              contentStyle={{
                background: 'hsl(var(--background))',
                border: '1px solid hsl(var(--border))',
                borderRadius: '0.75rem',
              }}
            />

            {mode === 'feels' && (
              <Area
                type="monotone"
                dataKey="actual"
                stroke="hsl(var(--muted-foreground))"
                strokeWidth={1.5}
                strokeOpacity={0.5}
                fill="none"
                dot={false}
                isAnimationActive={false}
                baseValue="dataMin"
              />
            )}

            <Area
              type="monotone"
              dataKey={mode === 'actual' ? 'actual' : 'feels'}
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              fill={mode === 'actual' ? 'url(#dailyActualFill)' : 'url(#dailyFeelsFill)'}
              baseValue="dataMin"
            />

            {highPoint && (
              <ReferenceDot
                x={highPoint.hour}
                y={highPoint[activeKey]}
                r={4}
                fill="hsl(var(--primary))"
                stroke="white"
                strokeWidth={2}
                label={{ value: 'H', position: 'top', fontSize: 11, fontWeight: 700 }}
              />
            )}
            {lowPoint && (
              <ReferenceDot
                x={lowPoint.hour}
                y={lowPoint[activeKey]}
                r={4}
                fill="hsl(var(--muted-foreground))"
                stroke="white"
                strokeWidth={2}
                label={{ value: 'L', position: 'top', fontSize: 11, fontWeight: 700 }}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

            {/* Explain differences between daily and hourly extremes */}
      {hasDailyHourlyMismatch && (
        <p className="text-xs text-foreground/50">
          Daily highs and lows are model-reported extremes.
          The H/L markers show the highest and lowest
          hourly temperatures, which may differ.
        </p>
      )}

        <div>
          <div className="flex flex-wrap justify-between items-baseline gap-1 mb-3">
            <div className="text-lg font-semibold">
              Precipitation
            </div>

            {precipChance != null && (
              <span className="flex items-center gap-1.5 text-sm text-foreground/70">
                <span className="h-2 w-2 rounded-full bg-primary/70" />
                {Math.round(precipChance)}% chance
              </span>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3 text-sm mb-3">
            <div>
              <dt className="text-foreground/70">
                Daily total
              </dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatAmount(precipitation.dailyTotal)}
              </dd>
            </div>

            {precipitation.isToday && (
              <div>
                <dt className="text-foreground/70">
                  Estimated remaining
                </dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {formatAmount(precipitation.remaining)}
                </dd>
              </div>
            )}
          </dl>

          <div className="glass-panel p-4 h-32">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartRows}
                margin={{
                  top: 0,
                  right: side,
                  left: side,
                  bottom: 0,
                }}
              >
                {timeAxis}

                <YAxis hide domain={[0, 100]} />

                <Tooltip
                  content={<CustomPrecipTooltip />}
                  cursor={{ fill: 'hsl(var(--foreground) / 0.05)' }}
                />

                <Bar
                  dataKey="precip"
                  fill="hsl(var(--primary) / 0.67)"
                  radius={[3, 3, 0, 0]}
                />

                <Bar
                  dataKey="precipAmount"
                  fill="hsl(210, 100%, 50%)"
                  radius={[2, 2, 0, 0]}
                  barSize={6}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {precipitation.prorated && (
            <p className="text-xs text-foreground/60 mt-2">
              The estimate assumes steady precipitation this hour.
            </p>
          )}
        </div>
    </div>
  );
}
