import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ForecastStrip } from './components/ForecastStrip';
import { RoutinePanel } from './components/RoutinePanel';
import { SafetyCards } from './components/SafetyCards';
import { fetchConditions, generatePlan } from './lib/api';
import type {
  ConditionsResponse,
  IndoorHeatingType,
  LanguageType,
  PersonaType,
  PlanResponse,
} from './types/conditions';

const QUICK_CITIES = [
  'Delhi',
  'Mumbai',
  'Bengaluru',
  'Kozhikode',
  'Shimla',
  'Kolkata',
] as const;

function getNaqiBadgeClass(category: string): string {
  switch (category) {
    case 'Good':
      return 'border-emerald-300 bg-emerald-100 text-emerald-950';
    case 'Satisfactory':
      return 'border-lime-300 bg-lime-100 text-lime-950';
    case 'Moderately Polluted':
      return 'border-amber-300 bg-amber-100 text-amber-950';
    case 'Poor':
      return 'border-orange-400 bg-orange-100 text-orange-950';
    case 'Very Poor':
      return 'border-rose-400 bg-rose-100 text-rose-950';
    default:
      return 'border-red-700 bg-red-100 text-red-950';
  }
}

/**
 * Root VayuSaathi dashboard wired to `/api/v1/conditions` and `/api/v1/plan`.
 */
export function App(): JSX.Element {
  const [city, setCity] = useState<string>('Delhi');
  const [persona, setPersona] = useState<PersonaType>('general');
  const [indoorHeating, setIndoorHeating] =
    useState<IndoorHeatingType>('none');
  const [hasAirPurifier, setHasAirPurifier] = useState<boolean>(false);
  const [language, setLanguage] = useState<LanguageType>('en');

  const [conditions, setConditions] = useState<ConditionsResponse | null>(null);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [isLoadingConditions, setIsLoadingConditions] = useState<boolean>(true);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const loadCityConditions = useCallback(
    async (targetCity: string, signal?: AbortSignal): Promise<void> => {
      if (!targetCity.trim()) {
        return;
      }
      setIsLoadingConditions(true);
      setErrorMessage('');
      try {
        const data = await fetchConditions(targetCity, signal);
        setConditions(data);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to load air quality conditions. Try again.',
        );
      } finally {
        setIsLoadingConditions(false);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCityConditions('Delhi', controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadCityConditions]);

  const handleQuickCity = (selectedCity: string): void => {
    setCity(selectedCity);
    setPlan(null);
    void loadCityConditions(selectedCity);
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (!city.trim()) {
      setErrorMessage('Enter a city name to generate your safe routine.');
      return;
    }
    setIsGeneratingPlan(true);
    setErrorMessage('');
    try {
      const response = await generatePlan({
        city: city.trim(),
        persona,
        activities: ['Morning commute', 'Evening errands'],
        indoor_heating: indoorHeating,
        has_air_purifier: hasAirPurifier,
        language,
      });
      setConditions(response.conditions);
      setPlan(response);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to generate your daily routine. Try again.',
      );
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                VayuSaathi
              </h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Urban air quality and winter health assistant for India
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              CPCB NAQI + WHO 2021
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <section
          aria-labelledby="controls-heading"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
        >
          <h2
            id="controls-heading"
            className="text-base font-semibold text-slate-900 sm:text-lg"
          >
            City and household profile
          </h2>

          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK_CITIES.map((quickCity) => (
              <button
                key={quickCity}
                type="button"
                onClick={() => handleQuickCity(quickCity)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  city.trim().toLowerCase() === quickCity.toLowerCase()
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {quickCity}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label
                htmlFor="city-input"
                className="block text-xs font-medium text-slate-700"
              >
                City name
              </label>
              <input
                id="city-input"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Enter an Indian or global city"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
              />
            </div>

            <div>
              <label
                htmlFor="persona-select"
                className="block text-xs font-medium text-slate-700"
              >
                Persona
              </label>
              <select
                id="persona-select"
                value={persona}
                onChange={(e) => setPersona(e.target.value as PersonaType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
              >
                <option value="general">General adult</option>
                <option value="child">Child</option>
                <option value="elderly">Elderly</option>
                <option value="asthma_respiratory">Asthma / respiratory</option>
                <option value="outdoor_worker">Outdoor worker</option>
                <option value="runner_athlete">Runner / athlete</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="heating-select"
                className="block text-xs font-medium text-slate-700"
              >
                Indoor heating
              </label>
              <select
                id="heating-select"
                value={indoorHeating}
                onChange={(e) =>
                  setIndoorHeating(e.target.value as IndoorHeatingType)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
              >
                <option value="none">None</option>
                <option value="electric_heater">Electric heater</option>
                <option value="angithi_charcoal">Angithi / charcoal</option>
                <option value="gas_geyser">Gas geyser</option>
                <option value="wood_stove">Wood stove</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="language-select"
                className="block text-xs font-medium text-slate-700"
              >
                Plan language
              </label>
              <select
                id="language-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>

            <div className="flex items-center gap-2 sm:col-span-2">
              <input
                id="purifier-toggle"
                type="checkbox"
                checked={hasAirPurifier}
                onChange={(e) => setHasAirPurifier(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <label
                htmlFor="purifier-toggle"
                className="text-sm text-slate-700"
              >
                Household has an ozone-free HEPA air purifier
              </label>
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={isGeneratingPlan}
                className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:w-auto"
              >
                {isGeneratingPlan ? 'Generating routine...' : 'Get Safe Routine'}
              </button>
            </div>
          </form>
        </section>

        <div aria-live="polite" className="space-y-6">
          {errorMessage !== '' && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
            >
              {errorMessage}
            </div>
          )}

          {isLoadingConditions && conditions === null && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
              Loading live air quality and weather conditions...
            </div>
          )}

          {conditions !== null && (
            <>
              <section
                aria-labelledby="hero-heading"
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2
                      id="hero-heading"
                      className="text-lg font-bold text-slate-900 sm:text-xl"
                    >
                      {conditions.location.name}
                      {conditions.location.admin1 !== null
                        ? `, ${conditions.location.admin1}`
                        : ''}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Dominant pollutant:{' '}
                      <span className="font-mono uppercase text-slate-700">
                        {conditions.naqi.dominant_pollutant}
                      </span>
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      conditions.is_fallback
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {conditions.is_fallback
                      ? 'Modelled Fallback'
                      : 'Live Station'}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">
                      CPCB NAQI
                    </p>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2">
                      <span className="text-3xl font-bold text-slate-900">
                        {conditions.naqi.index}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getNaqiBadgeClass(conditions.naqi.category)}`}
                      >
                        {conditions.naqi.category}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">
                      PM2.5 vs WHO 2021 (15 µg/m³)
                    </p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {conditions.naqi.who_pm25_multiple !== null
                        ? `${conditions.naqi.who_pm25_multiple}× WHO`
                        : 'N/A'}
                    </p>
                    <p className="text-xs text-slate-600">
                      {conditions.pollutants.pm2_5 !== null
                        ? `${conditions.pollutants.pm2_5} µg/m³`
                        : 'PM2.5 unavailable'}
                    </p>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">
                      Weather
                    </p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {conditions.weather.temp_c}°C
                    </p>
                    <p className="text-xs text-slate-600">
                      Feels like {conditions.weather.feels_like_c}°C · Wind{' '}
                      {conditions.weather.wind_kph} km/h
                    </p>
                  </div>
                </div>
              </section>

              <ForecastStrip hourlyWindow={conditions.hourly_window} />

              <SafetyCards
                safety={conditions.safety}
                weather={conditions.weather}
              />
            </>
          )}

          {plan !== null && <RoutinePanel plan={plan} />}
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6">
          <p className="text-xs leading-relaxed text-slate-600">
            <strong className="font-semibold text-slate-800">
              Not medical advice:
            </strong>{' '}
            VayuSaathi provides environmental and general wellness guidance
            only. Consult a qualified doctor for active breathing symptoms,
            pregnancy, young children, or chronic lung or heart conditions.
          </p>
        </div>
      </footer>
    </div>
  );
}
